# MongoDB CRUD Quest: Build Plan

A browser game that teaches MongoDB CRUD from the very basics to advanced use, through hands-on **mongosh** querying. Every player queries **one shared, read-only Library database**. Commands that would change data run against a throwaway scratch copy, so the shared library is never written. Players choose their level. Level 1 has two tracks: **Absolute Beginner** and **Coming from SQL**. An additional **20-minute Workshop track** covers all four CRUD operations in one facilitated session. The same codebase runs as a **hosted multi-user site** and as a **locally deployable** app.

---

## Table of Contents
1. [Goals & Non-Goals](#1-goals--non-goals)
2. [Player Experience](#2-player-experience)
3. [Curriculum: Levels & Challenges](#3-curriculum-levels--challenges)
4. [Game Mechanics](#4-game-mechanics)
   - [4A. Workshop Track: CRUD in 20 Minutes](#4a-workshop-track-crud-in-20-minutes)
   - [4B. Take It to Atlas](#4b-take-it-to-atlas)
5. [System Architecture](#5-system-architecture)
6. [The mongosh Executor (core component)](#6-the-mongosh-executor-core-component)
7. [Scratch Engine & Sandboxes](#7-scratch-engine--sandboxes)
8. [Grader & Feedback Engine](#8-grader--feedback-engine)
9. [Content Format & Authoring](#9-content-format--authoring)
10. [The Library Database (shared, read-only)](#10-the-library-database-shared-read-only)
11. [Backend API](#11-backend-api)
12. [Where Data Lives](#12-where-data-lives)
13. [Frontend](#13-frontend)
14. [Sessions & Facilitator Access](#14-sessions--facilitator-access)
15. [Security & Abuse Prevention](#15-security--abuse-prevention)
16. [Configuration](#16-configuration)
17. [Local Deployment](#17-local-deployment)
18. [Hosted Deployment](#18-hosted-deployment)
19. [Observability](#19-observability)
20. [Testing Strategy](#20-testing-strategy)
21. [Repository Layout](#21-repository-layout)
22. [Build Phases & Acceptance Criteria](#22-build-phases--acceptance-criteria)
23. [Future Ideas](#23-future-ideas)
24. [Appendix: DATT Module 3 Coverage](#24-appendix-datt-module-3-coverage)

---

## 1. Goals & Non-Goals

### Goals
- Teach every core CRUD operation and its operators by having players **write real mongosh queries**.
- Cover everything in the **Developer Advocate Technical Training (DATT) Module 3: CRUD** practical guide, including its traps, validation habit and optional challenges. The mapping is in §24.
- **One shared Library DB, read-only, used by all players.** No player action can ever change it.
- Run queries on a **real MongoDB server**, so behavior, return values and error messages match production:
  - **Reads** go straight to the shared Library DB.
  - **Writes** (insert/update) run on a **throwaway scratch copy** of the library data, held in an in-memory MongoDB engine on the game server.
  - **Deletes** are **emulated**: no document is physically removed, even in the scratch copy. The executor records tombstones and returns the same result mongosh would (§6.9).
- Let players **pick any level**, while recommending a path.
- Offer two **Level 1 tracks**: Absolute Beginner and Coming from SQL.
- Offer an additional **Workshop track** that a facilitator can run in **20 minutes**, with a join code, live dashboard and projector view. It also works solo.
- Ship **one codebase, two deployment modes**:
  - **Hosted:** multi-user, a single server instance, players' progress kept in their browsers.
  - **Local:** one command, no account, works offline. Good for workshops and self-study.
- **No second database.** Player progress lives in the browser; sessions, sandboxes and workshops live in server memory.
- Grade by **outcome** (results and collection state), never by matching query text, so every correct solution passes.

### Non-Goals (v1)
- User accounts, sign-in, cross-device progress sync, and a global leaderboard. These need a writable app database (see §23). Players can export and import their progress as a file instead.
- The aggregation framework as its own topic. It appears only in updates with an aggregation pipeline (Level 6).
- Driver syntax (Node, Python, etc.). The game is **mongosh only**.
- Running arbitrary JavaScript. Only a safe subset of mongosh is supported (see §6).
- Horizontal scaling across several server instances (because state lives in server memory).

---

## 2. Player Experience

### First visit
1. The landing page has a **Play now** button. Nobody needs an account; progress is saved in the browser automatically.
2. The **level map** shows Levels 1–7. All are unlocked, and a "Recommended next" badge marks the suggested one.
3. Opening Level 1 for the first time shows the **track picker**:
   - 🌱 **Absolute Beginner:** "I've never used a database."
   - 🔁 **Coming from SQL:** "I know `SELECT`, `INSERT`, `UPDATE`, `DELETE`."
4. The player can switch tracks at any time from Level 1's header or from Settings.

### Workshop entry
- **In a facilitated session:** open `/join` (or scan the QR code), enter the 6-character code and a nickname, and wait in the lobby until the facilitator starts. No account needed.
- **Solo:** the Home screen has a **⏱ 20-min Workshop** card next to the level map.
- Details are in §4A.

### Challenge loop
```
Read story/task ─► Explore with Run ─► Submit (graded)
      ▲                                     │
      └── Hint (costs a star) / Reset ◄── Feedback
                                            │ pass
                                            ▼
              Stars + XP + Concept card ─► Next challenge
```

Every challenge is either **read** or **write** mode (§7):
- **Read-mode** challenges (`find`, counts, projections…) run directly on the **shared Library DB**. The data viewer labels it "Shared library (read-only)".
- **Write-mode** challenges run on the player's **own scratch copy**, seeded from the library when the challenge opens. The data viewer labels it "Your copy".

Buttons:
- **Run (Ctrl/Cmd+Enter):** executes the code and shows mongosh-style output. In write mode, changes persist in the player's copy until Reset.
- **Submit (Ctrl/Cmd+Shift+Enter):** runs the code on a fresh copy (write mode) or on the library (read mode), then grades it. Grading is deterministic and not affected by earlier Runs.
- **Reset (write mode):** re-copies the library data into the player's scratch copy and clears emulated deletes.

---

## 3. Curriculum: Levels & Challenges

All levels share one domain: a city **library** with books, members, loans, holds and three branches (see §10). Every level ends with a ⚔️ **Boss** challenge that combines its concepts. Every challenge links to the relevant MongoDB docs page. The **R/W** column shows whether the challenge runs on the shared library (R) or the player's scratch copy (W).

### Level 1: Foundations (two tracks)

Both tracks cover the same **learning outcomes**: what a document and a collection are, and how to use `find`, `findOne`, `insertOne`, `insertMany`, `updateOne` with `$set`, `deleteOne` and `deleteMany`. Finishing **either** track marks Level 1 complete. Stars are stored per track, so a player can do both.

#### 🌱 Track B: Absolute Beginner
Assumes no database knowledge. Uses the `starter_books` collection (1,000 docs, shown to the player as `books`; mongosh prints 20 at a time), heavy scaffolding, fill-in-the-blank starters and an "Explain this output" annotation after each Run.

| ID | Title | Task | Teaches | R/W |
|---|---|---|---|---|
| L1B-00 | Is the data there? | List the collections, then count the books. | `show collections`, `db.getName()`, `countDocuments()` to confirm data is loaded | R |
| L1B-01 | What's on the shelf? | Show every book. | `db.books.find()`, what a document looks like, `_id` | R |
| L1B-02 | Anatomy of a document | Find the book whose `title` is `"Dune"`. | `findOne`, fields and values, strings vs numbers | R |
| L1B-03 | Same author, many books | Find all books by `"Ursula K. Le Guin"`. | exact-match filters, multiple results; `authors` is a list, and `{ authors: "…" }` matches if any name in it matches | R |
| L1B-04 | A donated book | Add a donated book with given fields. | `insertOne`, `insertedId`, auto `_id` | W |
| L1B-05 | The donation box | Add three books at once. | `insertMany`, arrays of documents | W |
| L1B-06 | Wrong year | Correct one book's `year`. | `updateOne`, `$set`, filter + update parts | W |
| L1B-07 | Lost book | Remove one book by its `isbn`. | `deleteOne`, `deletedCount` | W |
| L1B-08 | Weed the shelf | Remove all books with `status: "withdrawn"`. | `deleteMany`, why filters matter | W |
| L1B-09 | What's in an `_id`? | Find when the book *Dune* was catalogued, using only its `_id`. | ObjectId anatomy (4-byte timestamp, 5-byte random value, 3-byte counter), `getTimestamp()`, ObjectId is not a UUID, auto-assigned on insert | R |
| L1B-⚔️ | Opening Day | Catalogue 2 donated books, fix a year, remove a damaged copy, then show the shelf. | Multi-statement scripts | W |

Beginner-only UI aids:
- A **Concept primer** card before L1B-01 covering JSON, documents, collections and databases, with a diagram.
- **Starter code with blanks**, e.g. `db.books.findOne({ title: ___ })`.
- **Explain this output:** annotations on the shell output, such as "`acknowledged: true` means the server accepted your write".
- **Mistake translator:** turns raw errors into plain English. For example, `SyntaxError: Unexpected token` becomes "Looks like a missing `}` or `,`".

#### 🔁 Track S: Coming from SQL
Every challenge shows the **SQL statement** to translate. A **Rosetta panel** in the sidebar maps terms (table→collection, row→document, column→field, primary key→`_id`, JOIN→embedding or `$lookup`). The track points out where MongoDB behaves differently, using "SQL Trap ⚠️" challenges. It uses the full `books` (1,200) and `members` (1,000) collections.

| ID | SQL shown | Expected mongosh idea | Teaches | R/W |
|---|---|---|---|---|
| L1S-00 | `SHOW TABLES;` then `SELECT COUNT(*) FROM books;` | `show collections`, `db.books.countDocuments()` | databases & collections, confirming data is loaded | R |
| L1S-01 | `SELECT * FROM books;` | `db.books.find()` | collections, cursors | R |
| L1S-02 ⚠️ | `SELECT b.* FROM books b JOIN book_authors ba ON ba.book_id = b.id WHERE ba.author = 'Frank Herbert';` | `find({ authors: "Frank Herbert" })` | filter document = WHERE; the many-to-many join table becomes an `authors` array, and equality matches any element | R |
| L1S-03 | `SELECT title, year FROM books WHERE genre = 'scifi';` | `find(filter, { title: 1, year: 1, _id: 0 })` | projection, `_id` is included by default | R |
| L1S-04 | `SELECT * FROM books ORDER BY year DESC LIMIT 3;` | `.sort({ year: -1 }).limit(3)` | cursor methods | R |
| L1S-05 | `INSERT INTO books (...) VALUES (...);` | `insertOne({...})` with an extra field | no fixed schema, flexible documents | W |
| L1S-06 | `INSERT INTO books VALUES (...), (...);` | `insertMany([...])` | bulk insert | W |
| L1S-07 ⚠️ | `UPDATE books SET loanPeriodDays = 7 WHERE genre = 'reference';` | `updateMany(...)`. `updateOne` changes only **one** doc. | the updateOne vs updateMany trap | W |
| L1S-08 ⚠️ | `DELETE FROM books WHERE status = 'lost';` | `deleteMany({ status: "lost" })` | `deleteMany({})` = `DELETE` with no WHERE | W |
| L1S-09 | `SELECT b.title FROM books b JOIN formats f ON f.book_id = b.id WHERE f.type = 'audiobook';` | `find({ "format.type": "audiobook" })` | embedded docs replace many JOINs, dot notation | R |
| L1S-10 ⚠️ | `SELECT * FROM members WHERE phone IS NULL;` | `{ phone: null }` matches null **and** missing | null vs missing | R |
| L1S-11 ⚠️ | `id INT AUTO_INCREMENT` / `UUID()` | `findOne(...)._id.getTimestamp()` | `_id` is an ObjectId: 4-byte timestamp + 5-byte random + 3-byte counter, roughly time-ordered, not a sequence and not a UUID | R |
| L1S-⚔️ | A 5-statement SQL migration script | equivalent mongosh script | translating whole scripts | W |

SQL-track extras:
- The **Show SQL equivalent** setting is on by default for SQL-track players. Challenges in Levels 2–7 that define `sqlEquivalent` then show it as an optional hint that costs no stars.
- **"Why is it different?"** callouts on SQL Trap challenges.

### Level 2: Finding Things (all read mode)
| ID | Title | Teaches |
|---|---|---|
| L2-01 ⚠️ | Quick reads: "200 pages **or fewer**" | `$lte` vs `$lt`: inclusive vs exclusive boundaries. The data has books with exactly 200 pages, so `$lt` gives a smaller count. |
| L2-02 | Between the wars (1919 ≤ year ≤ 1939) | combining `$gte` and `$lte` on one field |
| L2-03 | Genre night | `$in`, `$nin` |
| L2-04 | Everything except lost books | `$ne` (and how it matches missing fields) |
| L2-05 | Just the labels | projection: include, exclude, `_id: 0` |
| L2-06 | Five longest books | `sort` + `limit` |
| L2-07 | Page 2 of the catalog | `skip` + `limit`, sort stability |
| L2-08 | How many can be borrowed? | `countDocuments` with a filter, and why `find().count()` is deprecated |
| L2-09 | Longest book under 300 pages | the "filtered maximum" pattern: filter, `sort` descending, `limit(1)`; there is no `max()` query operator |
| L2-⚔️ | The picky reader | combined filters + projection + sort + limit |

### Level 3: Logic & Shape (all read mode)
| ID | Title | Teaches |
|---|---|---|
| L3-01 | Short OR very old | `$or` |
| L3-02 | Two rules, one field | implicit AND vs explicit `$and` (same field twice) |
| L3-03 | Neither this nor that | `$nor` |
| L3-04 | Titles NOT starting with "The" | `$not` + `$regex` |
| L3-05 | Missing publisher | `$exists` |
| L3-06 | Data quality hunt: years stored as strings | `$type` (`"string"`, `"double"`, `"int"`) on `dirty_books` |
| L3-07 | Null or nothing? | `{f: null}` vs `{f: {$exists: false}}` vs `{f: {$type: "null"}}` |
| L3-08 | Catalog search box | `$regex` with the `i` flag, anchors |
| L3-09 | Same answer, two ways | Count books whose `status` is `"lost"` or `"damaged"`, first with `$or`, then with `$in`; both counts must match. Teaches when `$in` is the idiomatic choice (equality on one field), and that `$or` takes documents while `$in` takes plain values in an array. |
| L3-⚔️ | Clean-up report | find all inconsistent documents with complex logic |

### Level 4: Changing Data (write mode)
| ID | Title | Teaches |
|---|---|---|
| L4-01 | Copy returned | `$inc` on `available` |
| L4-02 | Late fees up 10% | `updateMany` + `$mul` on members' `finesDue` |
| L4-03 | Retire a field | `$unset` (`legacyShelfCode`) |
| L4-04 | Schema rename | `$rename` (`isbn10` → `isbnLegacy`) |
| L4-05 | Loan period limits | `$min`, `$max` |
| L4-06 | New branch hours | `replaceOne`; it keeps `_id` |
| L4-07 ⚠️ | The accidental replace | why `updateOne(filter, { year: 1999 })` errors in mongosh, and the fix |
| L4-08 | Purge withdrawn copies | `deleteMany` with a compound filter |
| L4-09 | New field, no migration | `updateMany` + `$set` adding `repairFee: 15` to every damaged book; `$set` creates a missing field as readily as it overwrites one, so the schema evolves without a migration step |
| L4-10 ⚠️ | Only where it already exists | `$inc` `repairFee` by 5 for Hilltop books **that already have one**. Without a `{ repairFee: { $exists: true } }` guard, `$inc` silently creates the field (treating missing as 0) on every other Hilltop book, with no error. |
| L4-11 ⚠️ | Matched but not modified | First count how many Central books don't yet have `loanPeriodDays: 21`, then set it on all Central books. Read why `modifiedCount` is lower than `matchedCount` (some already had the value). |
| L4-12 ⚠️ | Run it twice? | Raise every member's `finesDue` by 10% exactly once. In Run mode, running it twice compounds the change; Reset fixes it. Teaches that `$set` is idempotent but `$inc`, `$mul` and `$push` are not. Also accepts the pipeline form `[{ $set: { finesDue: { $multiply: ["$finesDue", 1.1] } } }]`. |
| L4-⚔️ | Stocktake day | several update operators in one update doc |

### Level 5: Nested Docs & Arrays
| ID | Title | Teaches | R/W |
|---|---|---|---|
| L5-01 | Members in Riverton | dot notation into `address.city` | R |
| L5-02 | Tagged "classic" | matching a scalar inside an array | R |
| L5-03 | Has all tags | `$all` | R |
| L5-04 | Exactly 3 tags | `$size` | R |
| L5-05 | Loans with a twice-renewed overdue item | `$elemMatch` on `loans.items` (vs separate conditions) | R |
| L5-06 | Add a tag / no duplicates | `$push` vs `$addToSet` | W |
| L5-07 | Remove a tag / last tag | `$pull`, `$pop` | W |
| L5-08 | Keep only the top 3 ratings | `$push` + `$each` + `$sort` + `$slice` | W |
| L5-09 | Fix the one bad rating (score 6 of 5) | positional `$` | W |
| L5-10 | Renew every item in loan 1042 | all-positional `$[]` | W |
| L5-11 | Renew only items with < 2 renewals | filtered positional `$[id]` + `arrayFilters`: the identifier name is arbitrary but must match; `arrayFilters` accept any query operator; they work even with an outer filter of `{}`, and the outer filter exists only so MongoDB can use an index | W |
| L5-12 ⚠️ | Dot path vs whole sub-document | Why `{ address: { city: "Riverton" } }` finds nothing while `{ "address.city": "Riverton" }` works: an embedded-document match needs the exact sub-document, including every field and field order | R |
| L5-13 | Two filters, one update | one `updateMany` with two identifiers: double `lateFee` on items with ≥ 3 renewals (`$[heavy]`) and zero it on items already returned (`$[back]`), each with its own `arrayFilters` entry | W |
| L5-⚔️ | Returns desk | nested + array operators combined | W |

### Level 6: Power Moves
| ID | Title | Teaches | R/W |
|---|---|---|---|
| L6-01 | Reading-challenge stats | `upsert: true` | W |
| L6-02 | First-time defaults | `$setOnInsert` | W |
| L6-03 | Next library card number | `findOneAndUpdate` + `$inc` + `returnDocument: "after"` on `counters` | W |
| L6-04 | Serve the holds queue | `findOneAndDelete` + `sort` on `holds` | W |
| L6-05 | Last inventory check | `$currentDate` | W |
| L6-06 | More holds than copies | `$expr` comparing two fields (`holdsCount` vs `available`), then with arithmetic: `available` less than `copies` minus 2 (`$subtract`) | R |
| L6-07 | Recalculate loan fees | update with an aggregation pipeline (`$set` + `$sum` over `items.lateFee`) | W |
| L6-08 | Every genre we stock | `distinct` | R |
| L6-09 | Average rating | pipeline update computing a new field from an array: `[{ $set: { avgRating: { $avg: "$ratings.score" } } }]`; one server-side pass instead of reading every document and calling `updateOne` per document; the square brackets are what make it a pipeline | W |
| L6-10 ⚠️ | Drop each book's lowest rating | pipeline update with `$filter` + `$min`; `"$ratings"` (field) vs `"$$r"` (loop variable). The data includes a book with two tied lowest scores: the value-based answer removes both, and the concept card discusses how to remove only one. | W |
| L6-11 (optional) | Average of written reviews only | `$avg` over `$map` of `$filter`: average only ratings that have `text` | W |
| L6-⚔️ | Summer reading rush | upserts + atomic counters + pipeline updates | W |

### Level 7: Pro Ops (Boss Level, all write mode)
| ID | Title | Teaches |
|---|---|---|
| L7-01 | New acquisitions | `bulkWrite` with mixed ops |
| L7-02 ⚠️ | Ordered vs unordered | duplicate-key failure behavior in each mode |
| L7-03 | No duplicate ISBNs | `createIndex({isbn:1}, {unique:true})`, then read the E11000 error |
| L7-04 | Why so slow? | `explain("executionStats")` on `catalog_large`: COLLSCAN vs IXSCAN, docs examined |
| L7-05 | Compound index order | the ESR rule (Equality, Sort, Range), verified with `explain` |
| L7-06 | Durable writes | `writeConcern: { w: "majority" }` |
| L7-07 | Transfer a loan | multi-document transaction moving a loan between members: `startSession`, `startTransaction`, commit/abort |
| L7-⚔️ | Book fair | bulk writes + index + transaction under constraints |

### ⏱ Workshop Track (additional)
9 timed challenges (W-01 … W-08 + Boss) plus 3 optional bonus challenges, on the `workshop_books` collection. It is separate from Levels 1–7; the full agenda, pacing and facilitator features are in §4A.

**Totals:** 103 challenges: L1 has 24 across both tracks, L2 10, L3 10, L4 13, L5 14, L6 12, L7 8, and 12 in the Workshop track. Challenges marked *(optional)* and the workshop bonus challenges are not required to complete their level.

---

## 4. Game Mechanics

### Stars (max 3 per challenge)
| Star | Condition |
|---|---|
| ⭐ 1 | Solved |
| ⭐ 2 | Solved without using paid hints |
| ⭐ 3 | Met the challenge's `par`: number of Submits ≤ `par.attempts`, and if defined, the efficiency rule passes (e.g. `maxStatements: 1`, or "used `updateMany`, not a loop of `updateOne`") |

The server counts Submits and hints for the current session in memory and returns the stars earned. The browser keeps the best result per challenge.

### XP & ranks
- Each star gives `10 × level` XP. A Boss gives a ×2 bonus.
- Ranks: *Intern → Junior Dev → Query Crafter → Index Whisperer → Shard Lord → Atlas Legend*.
- Badges: e.g. "No Hints Level 3", "SQL Translator" (finished Track S), "Both Tracks", "Transaction Hero", "Workshop Graduate".
- XP, ranks and badges are calculated in the browser from the saved progress.

### Hints
- Three steps per challenge: **Nudge → Operator → Partial query.** The first paid hint costs one star (the "no hints" star). Opening more hints costs nothing extra.
- For SQL-track players, the SQL equivalent is free.

### Learning aids on every challenge
These follow the structure of the DATT Module 3 guide (objective → commands → validation → common errors → outcome → optional challenge):
- **Learning objective:** one line at the top of the task panel ("Combine a filter with sort and limit to find the biggest match").
- **Prove it (validation step):** after a pass, many challenges ask for one follow-up query that proves the result, e.g. "Show that no book still has `status: \"Completed\"`" (`countDocuments` returns 0). It is graded like a normal check and gives **+5 XP**. It never costs stars and can be skipped.
- **Common mistakes drawer:** after 2 failed Submits, a drawer lists the challenge's known mistakes, e.g. "`$in` needs an array, even for one value".
- **Outcome:** the result modal says what the player can now do ("You can choose between `$or` and `$in`").
- **Optional challenges:** a harder variation at the end of some levels. They give XP but aren't needed to complete the level.
- **Run-twice notice:** if a player Runs the same non-idempotent update (`$inc`, `$mul`, `$push`, or a pipeline that shrinks an array) twice in a row on their copy, the output panel says "You ran this twice. `$inc` isn't idempotent, so the change was applied twice. Press Reset to start over."

### Level selection
- All levels are open. The recommended path is L1 → L7.
- Each level card shows stars earned out of the total, % complete and the concepts covered.
- A "Skip-ahead check" (optional): 3 quick challenges that mark the level as "tested out".

### Progress portability
- Progress is saved in the browser (`localStorage`).
- **Export progress** downloads a small JSON file; **Import progress** loads one on another device or browser.
- Clearing browser data clears progress; Settings says so.

### Free-play (Playground)
- Starts in **read mode** on the shared library, with every collection and every read method.
- The first write command (insert/update/delete) creates the player's own **scratch copy** of the library collections, then runs on it. A banner says "You're now editing your own copy. The shared library is unchanged."
- **Reset** drops the copy and returns to read mode.

### Leaderboard
- There is no global leaderboard (no server-side storage).
- **Workshops** have a live leaderboard by nickname while the workshop runs (§4A).

---

## 4A. Workshop Track: CRUD in 20 Minutes

An **additional track** that sits beside Levels 1–7. It does not replace them. It is built for meetups, conference booths, classrooms and team onboarding: a facilitator runs a 20-minute session, and every attendee leaves having written each of the four CRUD operations in mongosh. Anyone can also play it **solo** from the Home screen.

### 4A.1 Design rules
- **Hard time box:** 2 min intro + 17.5 min of challenges + 0.5 min wrap-up = **20:00**.
- **One concept per challenge.** Every challenge has **starter code** (a skeleton with blanks), so nobody loses time on an empty editor.
- **One collection, one story:** the 1,000-document `workshop_books` collection, shown to players as `books`. The whole track runs in **write mode** on the player's scratch copy. Each challenge starts from the state the previous challenge's reference solution left, so the book a player donates in W-04 shows up again later (`seedAfter`, see §9).
- **Mixed audience:** suitable for complete beginners. Players with SQL experience can turn on "Show SQL equivalent" in the join screen; it is free and costs no points.
- **Nobody gets stuck:** hints appear automatically, and a "Show solution & continue" button unlocks after the target time + 60 s.

### 4A.2 Agenda (20:00)
| Clock | ID | Title | Task | Teaches | Target |
|---|---|---|---|---|---|
| 0:00 | — | Welcome & primer | Facilitator intro. Players see a 60-second primer card (document, collection, `db.books`). | the model | 2:00 |
| 2:00 | W-01 | What's on the shelf? | Show every book. | `find()` | 1:00 |
| 3:00 | W-02 | Quick reads | Find books with fewer than 200 pages. | filter + `$lt` | 2:00 |
| 5:00 | W-03 | Newest sci-fi | Show only `title` and `year` of the 3 newest sci-fi books. | projection, `sort`, `limit` | 2:30 |
| 7:30 | W-04 | A donation | Insert a given book. | `insertOne` | 2:00 |
| 9:30 | W-05 | Checked out | Reduce `available` for ISBN `978-0-14-118776-1` by 1. | `updateOne` + `$inc` | 2:00 |
| 11:30 | W-06 | Summer reading list | Mark every fantasy book `summerList: true`. | `updateMany` + `$set` | 2:00 |
| 13:30 | W-07 | Staff pick | Add the tag `"staff-pick"` to the book donated in W-04, then find all staff picks. | `$push`, querying arrays | 2:00 |
| 15:30 | W-08 | Weed the shelf | Delete every book with `status: "withdrawn"`. | `deleteMany` (emulated) | 1:30 |
| 17:00 | W-⚔️ | Rush hour | 3-statement script: return a copy, delete a damaged book, list the summer reading list. | all of CRUD | 2:30 |
| 19:30 | — | Wrap-up | Results screen, class stats, "what to play next". | — | 0:30 |

**Bonus challenges for fast finishers** (outside the time box, never block the class): W-B1 `$in`, W-B2 `$or`, W-B3 `countDocuments`.

**Short variant (~15 min):** the facilitator can drop W-03 and W-07 at creation time, which saves 4:30.

### 4A.3 Pacing modes
| Mode | How it works | Best for |
|---|---|---|
| **Self-paced** (default) | Each player moves on when they pass or skip. The global countdown keeps time. | Booths, mixed skill levels |
| **Facilitator-paced** | Everyone works on the same challenge. The facilitator unlocks the next one, and early finishers get bonus challenges meanwhile. | Classrooms, live-coding talks |
| **Solo** | No facilitator. The player starts a personal 20-minute timer (optional). | Self-study |

### 4A.4 Scoring
The workshop uses **points** instead of stars, because points reward speed in a time box:
- **100** for a solve.
- **Speed bonus:** up to **+50**, scaled by time remaining under the challenge's target.
- **Auto-hints are free:** hint 1 appears at 50% of the target time, hint 2 at 100%. Opening a hint early costs **−10**.
- **Skip** ("Show solution & continue") gives **0** points for that challenge. The player still sees the concept card.
- Run and Submit use the normal `/challenges/:id/*` endpoints. When the session belongs to a workshop participant, Submit also updates the participant's points in server memory and notifies the dashboard (§4A.6).
- Finishing earns the **"Workshop Graduate"** badge, saved in the player's browser. The game recommends where to go next: Level 1 (Beginner or SQL track, based on the join-screen setting) if they skipped or used early hints, otherwise Level 2.

### 4A.5 Facilitator experience
1. **Create:** at `/facilitator`, enter the facilitator PIN, then pick a title, pacing mode, 20- or 15-minute variant, whether a leaderboard is shown, and whether SQL equivalents default to on. The game creates a **6-character join code**, a join URL, a QR code, and a private **facilitator key** stored in the facilitator's cookie.
2. **Lobby:** players open `/join`, enter the code and a **nickname** (no account, no email). The projector shows names as they join.
3. **Run:** the facilitator presses **Start**. The live dashboard (`/facilitator/:code`) shows:
   - a roster: nickname, current challenge, time on it, status (solving / stuck / done / skipped)
   - a funnel: how many players solved each challenge
   - the most common error types per challenge (error classes only, never players' code)
   - controls: **Pause/Resume** timer, **Unlock next** (facilitator-paced), **Broadcast hint** to everyone on a challenge, **Extend +2 min**, **End**
4. **Projector view** (`/w/:code/screen`): large countdown, current challenge (facilitator-paced), class progress bar, top 10 by points if the leaderboard is on.
5. **End:** players see their points, rank, concepts covered and a "Keep playing" link. The facilitator can export a CSV (nickname, points, challenges solved). Download it before leaving: ended workshops are kept in memory for only 2 hours.

**"Stuck" rule:** a player is flagged when they have spent more than the target time + 60 s on a challenge, or failed 3 Submits in a row.

### 4A.6 Real-time updates
- The server pushes updates to players, the dashboard and the projector with **Server-Sent Events** (`EventSource`), which pass through proxies and need no extra library.
- Workshop state lives in server memory (§12). State changes go through an in-process event bus (Node `EventEmitter`) that fans out to the SSE connections for that workshop.
- The timer is **server-authoritative**: the server stores `startedAt` and total paused time, and clients compute the countdown from those values plus a clock-offset estimate. Reconnecting clients get a full snapshot and then live events.

### 4A.7 Capacity & restarts
- Default cap: **200 participants per workshop** (`WORKSHOP_MAX_PARTICIPANTS`).
- A workshop causes bursts: everyone joins in the same minute, and Submits cluster at challenge boundaries. The k6 suite includes this scenario (§20).
- **Local workshops** (`docker compose up` on the facilitator's laptop, attendees on the same Wi-Fi) are expected to handle 50 players.
- **A server restart ends all running workshops**, because their state is in memory. Players keep their own progress (it's in their browsers). The deploy script refuses to deploy while a workshop is running unless forced (§18).

---

## 4B. Take It to Atlas

The game runs on its own library, but learners should leave able to do the same on a real cluster. A static **Take it to Atlas** page (`/atlas`) appears after Level 1, at the end of the Workshop, and in the Home menu. The game never asks for or stores Atlas credentials.

**Steps shown on the page:**
1. Create a free MongoDB Atlas account and an **M0** cluster (enough for every exercise).
2. Make sure you have **Project Owner** on the project. Organization Owners should add themselves as Project Owner first; it's needed to load sample data.
3. On the Clusters page, open the cluster's **(…)** menu → **Load Sample Dataset**. Wait about 5 minutes, then use **Browse Collections** to check that `sample_training` has its seven collections (companies, grades, inspections, posts, routes, trips, zips).
4. Connect: **Connect → Shell** and copy the connection string, or use the Atlas UI's built-in mongosh / Data Explorer.
   ```bash
   mongosh "mongodb+srv://<your-cluster-address>/" --apiVersion 1 --username <your-username>
   ```
5. Confirm the data landed:
   ```
   use sample_training
   show collections
   db.grades.countDocuments()      // 100000 on a standard load; 0 means it's still loading
   ```
6. **Practise on real data:** a "Same skill, real data" list maps game challenges to equivalent queries on `sample_training` (e.g. L2-01 → `db.grades.countDocuments({ student_id: { $lte: 65 } })`, L4-10 → the ROSEDALE `fine_value` update). The list is generated from the coverage map in §24.

**Habit to carry over:** `sample_training` is static and versioned, so results are repeatable. Run the query and record your own number, then validate it with a follow-up query, rather than trusting a number on a slide.

---

## 5. System Architecture

```
┌──────────────────────────── Browser ────────────────────────────┐
│ React + Vite + TS                                               │
│  Level map · Challenge screen · CodeMirror (mongosh) · Shell    │
│  output · Data viewer · Profile                                 │
│  Progress, XP, badges, settings → localStorage (+ export file)  │
└───────────────▲─────────────────────────────────┬───────────────┘
                │ JSON over HTTPS + SSE (signed session cookie)
┌───────────────┴─────────────────────────────────▼───────────────┐
│ Node 22 LTS + Express + TS   (ONE instance)                     │
│  ├─ Session cookie + in-memory rate limiter + per-session lock  │
│  ├─ Content service (challenges, validated by zod)              │
│  ├─ mongosh Executor: preprocess → acorn parse → AST allowlist  │
│  │     → interpreter → read-mode / write-mode routing           │
│  │     → emulated deletes → formatter                           │
│  ├─ Sandbox registry (memory): sandboxes, tombstones, attempts  │
│  ├─ Library cache (memory): library collections, loaded at boot │
│  ├─ Grader & Feedback Engine                                    │
│  └─ Workshop service (memory) + SSE hub                         │
└───────┬──────────────────────────────────────────┬──────────────┘
        │ read-only user (role: read)              │ local only, not exposed
┌───────▼──────────────────────────┐   ┌───────────▼───────────────┐
│ Library DB  (ONE, shared)        │   │ Scratch engine            │
│ MongoDB, database `library_vN`   │   │ in-memory mongod, replset │
│ books, members, loans, holds,    │   │ sbx_<session> databases   │
│ branches, counters, curated sets │   │ thrown away on restart    │
│ Atlas (hosted) / Docker (local)  │   │                           │
└──────────────────────────────────┘   └───────────────────────────┘
```

### Key design decisions
| Decision | Choice | Why |
|---|---|---|
| Query language | mongosh syntax, run by our **own safe interpreter** | Real mongosh is a full JS REPL, which is unsafe to expose to many users. A parser with an allowlist keeps mongosh syntax with no code execution. |
| Backend database | **One shared Library DB, read-only for the app** | Everyone learns on the same data. The app's database user only has the `read` role, so even a bug cannot change the library. |
| Reads | Run directly on the Library DB | Real query planner, real indexes, nothing to copy. |
| Inserts & updates | Run on a **throwaway scratch copy** in an in-memory MongoDB engine next to the server | Real write semantics (operators, upserts, indexes, transactions) without touching the library. |
| Delete commands | **Emulated** with tombstones; no physical delete | Data can't be destroyed, deletes can be restored, and the viewer can show exactly which documents a delete hit. Every other command filters out tombstoned docs, so behavior matches a real delete (§6.9). |
| Player progress | Browser `localStorage` + export/import file | No writable app database needed. |
| Sessions, sandboxes, workshops | Server memory | No writable app database needed. Requires a single server instance. |
| Grading | Precomputed expected outcomes + live custom checks | Fast, deterministic, accepts any correct solution. |
| Monorepo | pnpm workspaces | Shared types between web, server, content and the library dataset. |
| Editor | CodeMirror 6 | Lightweight, good on mobile, easy custom completions. |
| One container (+ scratch sidecar) | The server also serves the built web app | Same artifact runs locally and hosted. |

### Tech stack
- **Frontend:** React 18, Vite, TypeScript, React Router, TanStack Query, Zustand (with persist to `localStorage`), Tailwind CSS, CodeMirror 6, `jsondiffpatch` for the before/after views.
- **Backend:** Node 22 LTS, Express, TypeScript, `zod`, `acorn`, `mongodb` (Node driver v6+), `bson`/EJSON, `pino`, `helmet`, `express-rate-limit` (memory store), `cookie-signature`.
- **Library DB:** MongoDB 8.2. Atlas when hosted; Docker `mongo:8.2` or `mongodb-memory-server` locally (`mongo:8.0` cannot start on Linux kernels ≥ 6.19, SERVER-121912).
- **Scratch engine:** `mongod` 8.2 as a single-node replica set with its data directory on `tmpfs` (Docker/hosted), or `MongoMemoryReplSet` in `pnpm dev`.
- **Testing:** Vitest, Supertest, Playwright, k6, `fast-check`.
- **Tooling:** ESLint, Prettier, tsup or esbuild for the server bundle, GitHub Actions, Docker.

---

## 6. The mongosh Executor (core component)

Location: `packages/executor`. Input: source text written in the editor. Output: the shell-formatted output text plus a structured result for the grader.

### 6.1 Pipeline
```
source
  │ 1. Preprocess shell commands (line-based)
  │      show collections | show dbs | use <db> | it | cls
  │ 2. Parse remaining JS with acorn (ecmaVersion: "latest", sourceType: "script")
  │ 3. Validate AST against the allowlist (reject on first violation, with line/col)
  │ 4. Interpret statements sequentially in a tiny environment
  │ 5. Route each call: read mode → Library DB; write mode → player's scratch DB;
  │    deletes → emulation (§6.9)
  │ 6. Format each statement's value the way mongosh prints it
  ▼
{ outputs: [{stmt, text, value}], lastValue, error?, stats: {ms, ops} }
```

### 6.2 Supported syntax (allowlist)
**Allowed AST nodes**
- `Program`, `ExpressionStatement`, `VariableDeclaration` (`const`/`let`, simple identifier only), `EmptyStatement`
- `CallExpression`, `MemberExpression` (non-computed, or computed with a string or number literal), `NewExpression` (only `new Date(...)`)
- `ObjectExpression`, `Property` (no getters/setters/methods), `ArrayExpression`, `Literal` (string, number, boolean, null, **regex**), `TemplateLiteral` **without** expressions, `UnaryExpression` (`-` on numbers only)
- `Identifier`: only `db`, declared variables, and the allowed global constructors below

**Rejected:** functions, arrow functions, `this`, `eval`, assignments to anything except declarations, `for`/`while`/`if`, spread, `await`, imports, `__proto__`/`constructor`/`prototype` keys, computed member access with non-literals, more than **25 statements**, and source longer than **10 KB**.

**Allowed globals (mongosh BSON helpers):** `ObjectId()`, `ISODate()`, `new Date()`, `Date()`, `NumberInt()`, `NumberLong()`, `NumberDecimal()`, `Decimal128()`, `UUID()`, `Timestamp()`, `MinKey()`, `MaxKey()`.

**Number semantics match mongosh:** bare numeric literals are **doubles**. `NumberInt`/`NumberLong`/`NumberDecimal` produce the matching BSON types. This matters for `$type` challenges.

### 6.3 Object model
| Expression | Resolves to |
|---|---|
| `db` | `ShellDb`. In read mode it is bound to the Library DB; in write mode to the session's scratch DB. Its displayed name is always `library`. |
| `db.<name>` / `db.getCollection("<name>")` | `ShellCollection`. The name is translated through the challenge's collection map (e.g. `books` → `starter_books` in the library). Names not in the map give "collection not available in this challenge". |
| `db.getName()`, `db.getCollectionNames()` | values (only the mapped names) |
| Values returned by commands | read-only property access on documents and arrays (`db.books.findOne()._id`, `doc.ratings[0]`), plus ObjectId methods `getTimestamp()`, `toHexString()` and `equals()`. Used by the `_id` anatomy challenges (L1B-09, L1S-11). |
| `db.getMongo().startSession()` | `ShellSession` (write mode, Level 7 / playground only) |
| `session.getDatabase(<any>)` | `ShellDb` bound to the session (any name maps to the scratch DB) |
| `session.startTransaction(opts?)` / `commitTransaction()` / `abortTransaction()` / `endSession()` | transaction control |
| `db.getSiblingDB`, `db.adminCommand`, `db.runCommand`, `db.dropDatabase`, `db.eval`, `load`, `print` of non-values | **blocked** with a friendly message |

**`ShellCollection` methods** (each challenge narrows these with `allowedMethods`):
- Read: `find`, `findOne`, `countDocuments`, `estimatedDocumentCount`, `distinct`
- Insert: `insertOne`, `insertMany`
- Update: `updateOne`, `updateMany`, `replaceOne`, `findOneAndUpdate`, `findOneAndReplace`
- Delete (**emulated**, §6.9): `deleteOne`, `deleteMany`, `findOneAndDelete`
- Bulk: `bulkWrite`
- Index: `createIndex`, `createIndexes`, `getIndexes`, `dropIndex` (write mode: Level 7 / playground). In read mode, `getIndexes` shows the library's fixed indexes.
- Deprecated, allowed with a teaching warning: `insert`, `update`, `remove`, `count`. Like mongosh, these print a `DeprecationWarning`, and the UI explains the modern equivalent.

**Write commands in read mode:** a read-mode challenge never lists write methods in `allowedMethods`, so the executor rejects them with "This challenge reads the shared library; it doesn't change data." In the Playground, the first write command switches the session to write mode instead (§4). The Library DB user also lacks write privileges, as a second safety layer.

**`ShellCursor` (returned by `find`)**: `sort`, `limit`, `skip`, `projection`, `hint`, `collation`, `toArray`, `pretty` (no-op), `explain(verbosity?)`, `count` (deprecated warning), `itcount`, `size`. Cursors are lazy until printed. Printing shows the first 20 docs and `Type "it" for more`, as mongosh does, and the `it` command continues the last cursor.

### 6.4 Operator & option safety filter
Before any driver call, walk the filter, update and option documents:
- **Block** `$where`, `$function`, `$accumulator`, `$jsonSchema` (outside allowed challenges), `$out`, `$merge`, `$lookup`/`$unionWith` in pipeline updates, and `$text` when no text index exists.
- **Pipeline updates** allow only these stages: `$set`/`$addFields`, `$unset`, `$project`, `$replaceRoot`/`$replaceWith`.
- **Aggregation expressions** (in pipeline updates and `$expr`) are allowlisted: arithmetic (`$add`, `$subtract`, `$multiply`, `$divide`, `$round`, `$abs`), comparison (`$eq`, `$ne`, `$gt`, `$gte`, `$lt`, `$lte`, `$cmp`), array (`$filter`, `$map`, `$reduce`, `$size`, `$min`, `$max`, `$avg`, `$sum`, `$in`, `$arrayElemAt`, `$indexOfArray`, `$slice`, `$concatArrays`), conditional (`$cond`, `$ifNull`, `$switch`), string (`$concat`, `$toUpper`, `$toLower`), type (`$type`, `$toInt`, `$toDouble`), and variables (`$$<as-name>`, `$$ROOT`, `$$NOW`). Anything else is rejected with a friendly message.
- **Force** `maxTimeMS` on every operation: 1000 ms in read mode (the library is shared by everyone), 2000 ms in write mode. Strip any user-supplied `maxTimeMS` above the cap.
- **Cap** `insertMany`/`bulkWrite` size (default 500 ops) and document size (default 64 KB per doc).
- **Cap** indexes per collection (default 8).

### 6.5 Return values & errors (match mongosh)
| Call | Printed shape |
|---|---|
| `insertOne` | `{ acknowledged: true, insertedId: ObjectId('...') }` |
| `insertMany` | `{ acknowledged: true, insertedIds: { '0': ObjectId('...'), ... } }` |
| `updateOne/Many` | `{ acknowledged: true, insertedId: null, matchedCount: 1, modifiedCount: 1, upsertedCount: 0 }` |
| `deleteOne/Many` | `{ acknowledged: true, deletedCount: 2 }` (emulated, §6.9) |
| `bulkWrite` | `{ acknowledged: true, insertedCount, insertedIds, matchedCount, modifiedCount, deletedCount, upsertedCount, upsertedIds }` |
| errors | `MongoServerError: E11000 duplicate key error ...`, `MongoInvalidArgumentError: Update document requires atomic operators`, `SyntaxError: ... (2:14)` |

### 6.6 Output formatter (`formatShell(value)`)
Reproduce mongosh's printing style so the output looks like the real shell:
- Unquoted keys when they are valid identifiers, otherwise `'single-quoted'` keys.
- Strings in single quotes; `ObjectId('...')`, `ISODate('...')`, `Decimal128('...')`, `Long('...')`, `Int32(…)` only where mongosh shows it, `UUID('...')`, regex as `/x/i`.
- 2-space indentation, short objects on one line (≤ 72 chars), arrays of documents printed as `[ { ... }, { ... } ]`.
- Golden-file tests compare the formatter against real mongosh output captured once, stored in `packages/executor/test/golden/`.

### 6.7 Concurrency
- One active execution per session (a mutex keyed by session ID). A second request gets `409 RUN_IN_PROGRESS`.
- A process-wide concurrency cap with `p-limit` (default 64). Above the cap, requests queue for up to 3 s, then return `503 BUSY` with `Retry-After`.
- Separate connection pools: Library DB (`maxPoolSize` 50) and scratch engine (`maxPoolSize` 50).

### 6.8 Example: interpreting `db.books.updateMany({genre:"reference"},{$set:{loanPeriodDays:7}})`
1. AST: `CallExpression(MemberExpression(MemberExpression(db, books), updateMany), [ObjectExpression, ObjectExpression])`
2. The challenge is write mode, so `db` → ShellDb(scratch `sbx_ab12…`); `.books` → ShellCollection(`books`); `.updateMany` is in `allowedMethods` ✔
3. Arguments are evaluated into plain JS/BSON values, and the safety filter passes ✔
4. The filter is wrapped with `visible()` to skip emulated-deleted docs (§6.9), then the driver runs `collection.updateMany(filter, update, { maxTimeMS: 2000 })` on the scratch engine
5. Shell value: `{ acknowledged: true, insertedId: null, matchedCount: 49, modifiedCount: 49, upsertedCount: 0 }`

### 6.9 Emulated deletes (no physical delete)
Delete commands **never remove documents**, not even from the scratch copy. The executor emulates them: it works out which documents would be deleted and records their `_id`s as **tombstones**. The player sees exactly what mongosh would print, and every later command behaves as if those documents were gone.

Delete commands only appear in write-mode challenges, so they always run on the player's scratch copy. The shared library is never involved.

**Commands covered:** `deleteOne`, `deleteMany`, `findOneAndDelete`, the deprecated `remove()`, and `deleteOne`/`deleteMany` operations inside `bulkWrite`. `drop()` and `dropDatabase()` stay blocked (§6.3).

**Where tombstones are stored:** in server memory, on the session's sandbox entry: `tombstones: { <collection>: Set<_id> }` (§12). During Submit, which uses a fresh scratch DB (§7), tombstones are kept for that one request.

**How each delete is emulated**

`visible(filter)` means `{ $and: [filter, { _id: { $nin: <tombstones> } }] }`. If the collection has no tombstones, the filter is used unchanged.

| Command | Emulation | Value returned (same as mongosh) |
|---|---|---|
| `deleteOne(filter, opts)` | `find(visible(filter)).limit(1)` with the same `collation`/`hint`, so the query planner picks the same document a real `deleteOne` would; tombstone its `_id` | `{ acknowledged: true, deletedCount: 0 \| 1 }` |
| `deleteMany(filter, opts)` | `find(visible(filter), { projection: { _id: 1 } })`; tombstone every `_id` | `{ acknowledged: true, deletedCount: n }` |
| `findOneAndDelete(filter, { sort, projection })` | `findOne(visible(filter), { sort })`; tombstone it | the document (with projection applied), or `null` |
| `remove(filter, justOne?)` | as `deleteOne`/`deleteMany`, plus mongosh's `DeprecationWarning` | `{ acknowledged: true, deletedCount: n }` |
| `bulkWrite` delete ops | see **bulkWrite** below | counts merged into the normal bulkWrite result |
| `writeConcern` option on any delete | accepted, has no effect | — |

**How every other command respects tombstones**

| Command | Handling |
|---|---|
| `find` + cursor methods | the filter is wrapped with `visible()` before the query runs, so `sort`, `skip` and `limit` give correct results |
| `findOne`, `countDocuments`, `distinct` | wrapped with `visible()` |
| `estimatedDocumentCount` | the real count minus the number of tombstones |
| `updateOne/Many`, `replaceOne`, `findOneAndUpdate/Replace` | wrapped with `visible()`, so deleted documents can never match. An `upsert` whose only match was deleted inserts a new document, as it would for real. |
| A write that creates a document with a **tombstoned `_id`** (an insert with an explicit `_id`, or an upsert on `{_id: …}`) | MongoDB raises E11000 on the `_id` index, because the old document still exists. The executor catches this and replaces the stale document with the new one, removes the tombstone and reports normal success. This is the only time a tombstoned document's data changes. |
| A **unique-index** conflict on another field with a tombstoned document | The executor detects that the conflicting document is tombstoned and shows: "That key belongs to a document you deleted earlier. Deletes are simulated in this game; press Reset to reuse it." Content tests ensure no challenge depends on this case. |
| `explain()` | runs on the player's original, unwrapped query, so index lessons show a clean plan. If tombstones exist, `docsExamined` can include deleted documents, and the UI notes this. |
| `show collections`, `getCollectionNames` | unchanged, because collections are never dropped |

**bulkWrite:** the interpreter splits the op list into runs of consecutive non-delete ops, which are sent as real `bulkWrite` calls, and delete ops, which are emulated, and executes them in order. With `ordered: true` it stops at the first error, as MongoDB does; with `ordered: false` it continues. Write-error indexes are mapped back to positions in the player's original array, and all counts are merged into one mongosh-shaped result.

**Transactions:** tombstones created inside a transaction are staged on the `ShellSession`. Reads inside the transaction see them. `commitTransaction()` saves them; `abortTransaction()` discards them.

**Limits:** at most 5,000 tombstones per sandbox; above that the player is asked to Reset. Reset clears all tombstones (§7).

**What the player sees:**
- Shell output is identical to real mongosh.
- The data viewer has a **Deleted** tab listing tombstoned documents, greyed out. In Run mode each has a **Restore** button, which removes its tombstone.
- A footnote under the viewer: "Deletes are simulated. Your data is never removed."

---

## 7. Scratch Engine & Sandboxes

Location: `apps/server/src/sandbox`.

### 7.1 The scratch engine
- A `mongod` 8.2 single-node **replica set** (needed for transactions), used **only** for players' write-mode copies.
- Its data directory is on `tmpfs` (memory). Everything in it is thrown away when it restarts.
- It is reachable only from the game server: same pod/host network or a private Docker network, never exposed publicly.
- In `pnpm dev` it is a `MongoMemoryReplSet` started by the server. In Docker and hosted mode it is a `scratch` sidecar container (§17, §18).
- The server connects to it with full privileges; it holds nothing but throwaway copies.

### 7.2 Library cache
- At boot, the server reads every library collection that write-mode challenges use (§10) into memory, about 10 MB in total. It also checks that the library's `meta.datasetVersion` matches the version the content was built against, and refuses to start if not (§8.2).
- The library is read-only and versioned, so the cache never goes stale. Seeding a sandbox copies from this cache, not from the Library DB, which keeps load off the shared database.

### 7.3 Sandboxes
- **Naming:** `sbx_<sessionIdHash>` (16 hex chars) in the scratch engine. Workshop and playground copies use the same database.
- **Open a write-mode challenge:** drop the challenge's collections in the sandbox, then `insertMany` the cached library documents for each entry in the challenge's collection map (e.g. library `workshop_books` → sandbox `books`), and create any indexes the challenge lists. Seeds are 1,000–1,500 docs per collection (5,000 for `catalog_large` in Level 7), copied from the in-memory cache with `insertMany`. Target: under 150 ms per collection (under 500 ms for `catalog_large`).
- **Read-mode challenges** use no sandbox at all.
- **Submit (write mode):** seed a **scratch** DB (`sbx_<id>_g`), execute, grade, then drop it. This keeps the player's exploration state in the main sandbox intact.
- **Reset:** same as opening the challenge, and it also clears the sandbox's delete tombstones (§6.9).
- **Quotas per sandbox:** ≤ 20 collections, ≤ 20 MB data size (checked with `dbStats` after writes, sampled), ≤ 8 indexes per collection. Going over a quota gives a friendly error and an automatic reset suggestion.
- **Cleanup (janitor):** the in-memory sandbox registry records `lastUsedAt` for each sandbox. An in-process job runs every 10 min and drops sandboxes idle for more than `SANDBOX_TTL_MINUTES` (default 120 hosted, 240 local).
- **Memory budget:** the scratch engine's `tmpfs` size and WiredTiger cache are set so ~1,000 active sandboxes fit (each ≤ 20 MB, typically 1–4 MB; ~4 GB `tmpfs`). The server refuses to create new sandboxes above `SANDBOX_MAX_ACTIVE` and returns `503 BUSY`.

---

## 8. Grader & Feedback Engine

Location: `packages/grader`.

### 8.1 Check types (declared per challenge)
| Check | Passes when |
|---|---|
| `result` | The value of the last statement (or `resultFrom: <stmt index>`) equals the expected docs. Options: `ordered` (default `false`, `true` when the task requires a sort), `projectionExact` (default `true`). |
| `collectionState` | After execution, each listed collection equals its expected state (write mode only). |
| `returnValue` | Fields on the write result match, e.g. `{ modifiedCount: 4 }`, `{ upsertedCount: 1 }`. |
| `error` | The script raised the expected error code, e.g. `11000` (used in "make it fail" lessons). |
| `index` | An index with the given key (and options such as `unique`) exists. |
| `explain` | `explain()` output shows `IXSCAN` and/or `totalDocsExamined ≤ N`. |
| `methodUsed` | The AST contains, or does not contain, the given method/operator (for teaching goals like "use `$elemMatch`"). |
| `maxStatements` | Statement count ≤ N (a 3rd-star efficiency rule only). |

### 8.2 Expected outcomes (precomputed)
`pnpm content:build`:
1. Starts a `MongoMemoryReplSet` and seeds a local Library DB from `packages/library` at the current `datasetVersion`.
2. For each challenge, runs the `reference` solution through the **same executor**: read-mode challenges against that library, write-mode challenges against a scratch copy.
3. Writes `packages/content/dist/expected/<id>.json` with the result and collection states, stamped with the `datasetVersion`.

At runtime the grader compares against those files. Only `index`, `explain` and `error` checks run live. The server refuses to start if the content's `datasetVersion` differs from the Library DB's `meta.datasetVersion`.

### 8.3 Normalization (so any correct solution matches)
- "Collection state" means the **visible** documents: the physical documents minus tombstoned ones (§6.9). Expected outcomes are precomputed with the same emulation, so both sides match.
- Sort collection docs by a stable key (`_id` for library docs; `sortKey` from the challenge for new docs).
- Replace **generated** `ObjectId`s (not from the library) with placeholders matched on the challenge's `identityFields` (e.g. `isbn`).
- `$currentDate` and `new Date()` values: they must be within ±60 s of execution time and are then replaced with a placeholder.
- Numbers: by default `1` (int) equals `1.0` (double). The challenge can set `strictNumericTypes: true` for `$type` lessons.
- Field order inside documents is ignored unless `fieldOrderMatters: true`.

### 8.4 Feedback
1. **Structured diff:** missing docs, extra docs, and per-field changes (via `jsondiffpatch`). The UI renders it in the data viewer, with red for missing and green for extra.
2. **Count hints:** e.g. "You modified **1** document; expected **4**."
3. **Challenge-defined mistake rules** (checked in order, first match wins):
   ```ts
   mistakes: [
     { when: { returnValue: { modifiedCount: 1 } }, message: "Only one book changed. Which method updates *all* matches?" },
     { when: { methodUsed: "updateOne" }, message: "updateOne stops after the first match." },
     { when: { errorName: "MongoInvalidArgumentError" }, message: "Update needs an operator like $set." }
   ]
   ```
4. **Global mistake rules:** common syntax slips, quoting a number (`"10"` vs `10`), `$` operators placed outside braces, a projection mixing 1 and 0, and these from the DATT guide's troubleshooting lists:
   - `$in` / `$nin` / `$all` / `$or` given an object or a single value instead of an array
   - `$lt` used where the task says "or fewer" (or `$gt` for "or more"), detected when the count is off by exactly the boundary documents
   - `sort`/`limit`/`skip` passed inside `find()` arguments instead of chained after it
   - an embedded-document match (`{ address: { city: … } }`) where a dot path was meant
   - `$[name]` in the update without a matching `arrayFilters` entry (or the names differ)
   - a pipeline expression (`$avg`, `$filter`, `"$field"` references) in a plain-object update: "Wrap the update in `[ ]` to make it a pipeline"
   - `"$field"` used where a `$filter`/`$map` variable `"$$name"` was meant, and vice versa
   - `$inc` that created a field on documents that didn't have it (when the challenge expects an `$exists` guard)
   - `updateOne` where `updateMany` was needed (`matchedCount` of 1)

---

## 9. Content Format & Authoring

Location: `packages/content/src/levels/<level>/<id>.ts`. Each file is validated by a zod schema (`packages/content/src/schema.ts`).

```ts
export const challengeSchema = z.object({
  id: z.string(),                      // "L1S-07"
  level: z.number().int().min(0).max(7), // 0 = Workshop track
  track: z.enum(["beginner", "sql", "workshop"]).optional(), // Level 1 and Workshop only
  order: z.number().int(),
  title: z.string(),
  objective: z.string(),                // "Learning objective" line shown above the task
  story: z.string(),                    // markdown
  task: z.string(),                     // markdown, one clear instruction
  sqlEquivalent: z.string().optional(), // shown in SQL track / setting
  mode: z.enum(["read", "write"]),      // read = shared Library DB, write = scratch copy
  collections: z.record(z.string()),    // name the player types → library collection, e.g. { books: "starter_books" }
  indexes: z.array(indexSpecSchema).default([]), // write mode: indexes created on the copy
  allowedMethods: z.array(z.string()),  // read mode: read methods only
  starter: z.string().default(""),
  reference: z.string(),                // a correct mongosh solution
  alternatives: z.array(z.string()).default([]), // shown after pass; also tested
  checks: z.array(checkSchema).min(1),
  identityFields: z.array(z.string()).default(["_id"]),
  par: z.object({ attempts: z.number(), maxStatements: z.number().optional() }),
  hints: z.tuple([z.string(), z.string(), z.string()]),
  mistakes: z.array(mistakeSchema).default([]),
  concept: z.object({ title: z.string(), body: z.string(), docsUrl: z.string().url() }),
  outcome: z.string(),                  // "You can now…" shown in the result modal
  verify: z.object({                    // optional "Prove it" step after a pass
    task: z.string(),
    reference: z.string(),
    checks: z.array(checkSchema).min(1),
  }).optional(),
  commonErrors: z.array(z.string()).default([]), // shown in the Common mistakes drawer
  datt: z.array(z.string()).default([]),         // DATT Module 3 items covered, e.g. ["ex2.part3"] (§24)
  boss: z.boolean().default(false),
  bonus: z.boolean().default(false),    // optional challenge / workshop fast-finisher extra; not needed to complete the level
  // Workshop track only
  targetSeconds: z.number().int().optional(), // drives auto-hints, speed bonus, "stuck" flag
  seedAfter: z.string().optional(),           // start from the state left by this challenge's reference chain
});
```

### Example: SQL track (write mode)
```ts
export default {
  id: "L1S-07",
  level: 1,
  track: "sql",
  order: 7,
  title: "SQL Trap: Shorter loans for reference books",
  objective: "Update every matching document in one call, and know when updateOne is not enough.",
  story: "The head librarian wants every reference book loaned for **7 days** only.",
  task: "Translate the SQL below into mongosh.",
  sqlEquivalent: "UPDATE books SET loanPeriodDays = 7 WHERE genre = 'reference';",
  mode: "write",
  collections: { books: "books" },
  allowedMethods: ["find", "findOne", "updateOne", "updateMany"],
  starter: "db.books.",
  reference: 'db.books.updateMany({ genre: "reference" }, { $set: { loanPeriodDays: 7 } })',
  checks: [{ type: "collectionState" }, { type: "returnValue", expect: { modifiedCount: 49 } }],
  par: { attempts: 1, maxStatements: 1 },
  hints: [
    "In SQL, UPDATE changes every matching row. Does updateOne?",
    "Look at updateMany.",
    'db.books.updateMany({ genre: "reference" }, { $set: { ... } })',
  ],
  mistakes: [
    { when: { returnValue: { modifiedCount: 1 } }, message: "Only 1 of 49 reference books changed. updateOne stops at the first match." },
  ],
  concept: {
    title: "updateOne vs updateMany",
    body: "SQL `UPDATE` affects all matching rows. In MongoDB you choose: `updateOne` changes the first match, `updateMany` changes all of them.",
    docsUrl: "https://www.mongodb.com/docs/manual/reference/method/db.collection.updateMany/",
  },
  outcome: "You can translate an SQL UPDATE into updateMany and read its matchedCount.",
  verify: {
    task: "Prove it: show that no reference book still has a loan period other than 7 days.",
    reference: 'db.books.countDocuments({ genre: "reference", loanPeriodDays: { $ne: 7 } })',
    checks: [{ type: "result", expect: 0 }],
  },
  commonErrors: ["Using updateOne: only the first match changes.", "Forgetting $set: the update document needs an operator."],
  datt: ["ex2.part1"],
} satisfies Challenge;
```

### Example: Beginner track (read mode)
```ts
export default {
  id: "L1B-02",
  level: 1,
  track: "beginner",
  order: 2,
  title: "Anatomy of a document",
  objective: "Find a single document by matching one field exactly.",
  story: "A reader asks: *Do you have Dune?*",
  task: "Use `findOne` to get the book whose **title** is `\"Dune\"`.",
  mode: "read",
  collections: { books: "starter_books" },
  allowedMethods: ["find", "findOne"],
  starter: "db.books.findOne({ title: ___ })",
  reference: 'db.books.findOne({ title: "Dune" })',
  checks: [{ type: "result" }],
  par: { attempts: 2 },
  hints: [
    "Text values need quotes.",
    "Replace ___ with the title in quotes.",
    'db.books.findOne({ title: "Dune" })',
  ],
  mistakes: [{ when: { errorName: "SyntaxError" }, message: "Did you forget quotes around Dune?" }],
  concept: { title: "Documents & fields", body: "...", docsUrl: "https://www.mongodb.com/docs/manual/core/document/" },
  outcome: "You can use findOne with an exact-match filter.",
} satisfies Challenge;
```

### Authoring workflow
1. Add the challenge file. If it needs new data, change the library dataset in `packages/library` and bump `datasetVersion` (§10.4).
2. `pnpm content:validate`: schema checks, unique IDs, `allowedMethods` covers `reference` and `alternatives`, read-mode challenges list no write methods, every mapped collection exists in the dataset, docs URLs are well-formed, and **every item in the DATT coverage map (§24) is covered by at least one existing challenge**.
3. `pnpm content:test` runs, for every challenge:
   - `reference` **passes** all checks.
   - every `alternatives[]` entry **passes**.
   - `starter` **fails** (unless the challenge is explore-only).
   - each `mistakes[].example` (optional field) **fails** and triggers its own message.
4. `pnpm content:build` writes the expected outcomes (§8.2). For challenges with `seedAfter`, it first applies the library collections and then the reference solutions of the earlier challenges in the chain, and stores that state as the challenge's seed snapshot.
5. Preview with `pnpm dev` at `/dev/challenge/<id>`. This dev-only route has an "auto-solve" button.
6. Write an `AUTHORING.md` guide covering tone, one concept per challenge, and story length (≤ 3 sentences).

---

## 10. The Library Database (shared, read-only)

One MongoDB database, used by **every player**. The game server connects with a user that has only the `read` role on it. It is created and updated only by the JSON ingestion pipeline (§10.4), run by an operator with a separate admin connection string.

**Built:** `packages/library` (generator, ingestion pipeline, verifier). Locally, the database runs as the `library` service in `docker-compose.yml` on `mongo:8.2` (127.0.0.1:27018). `mongo:8.0` can't start on Linux kernels ≥ 6.19 (SERVER-121912), which recent Docker VMs use.

### 10.1 Collections
Every collection holds at least 1,000 documents, except `meta`, which is a single marker document.

| Collection | Docs | Used by |
|---|---|---|
| `books` | 1,200 | L1 SQL track, L2–L6, Playground |
| `members` | 1,000 | L1S-10, L3-07, L4-02, L5-01, L7-07 |
| `loans` | 1,500 | L5-05/10/11/13, L6-07, L7-07 (loan IDs 1001–2500) |
| `holds` | 1,000 | L6-04 (queue, sorted by `requestedAt`) |
| `branches` | 1,000 | L4-06. Three flagships (Central, Riverside, Hilltop) hold about half of all books. |
| `counters` | 1,001 | L6-03: `libraryCard` plus one card counter per branch |
| `starter_books` | 1,000 | L1 Beginner track (shown as `books`; mongosh shows 20 at a time) |
| `workshop_books` | 1,000 | Workshop track (shown as `books`); includes ISBN `978-0-14-118776-1` for W-05, plus withdrawn, fantasy and sci-fi books for every W-challenge |
| `dirty_books` | 1,000 | L3-06/07: inconsistent types, missing fields, legacy `author` strings |
| `catalog_large` | 5,000 | L7 index and `explain` lessons |
| `meta` | 1 | `{ _id: "dataset", datasetVersion: "2026.1", generatedFor, seed, counts }`, written last as the commit marker |

Total: 14,702 documents, about 9 MB of Extended JSON.

### 10.2 Document shapes
```js
// books (also starter_books, workshop_books, catalog_large)
{ _id: ObjectId, isbn: "978-0-441-17271-9", title: "Dune", authors: ["Frank Herbert"],
  genre: "scifi", tags: ["classic", "space"], year: Int32, pages: Int32, language: "en",
  publisher?: String, format: { type: "hardcover"|"paperback"|"ebook"|"audiobook", minutes?: Int32 },
  branch: "Central"|"Riverside"|"Hilltop", copies: Int32, available: Int32, holdsCount: Int32,
  status: "available"|"checked_out"|"lost"|"withdrawn"|"damaged",
  loanPeriodDays: Int32, replacementCost: Double, legacyShelfCode?: String, isbn10?: String,
  repairFee?: Double, ratings: [{ memberNo: String, score: Int32, text?: String }], addedAt: ISODate }
// `authors` always has 1–4 names: most books have one; co-written works such as
// "Good Omens" (Terry Pratchett, Neil Gaiman) have several.

// members
{ _id, memberNo: "M-0001", name, email: "…@example.com",
  address: { street, city, postcode }, joined: ISODate,
  membership: "standard"|"student"|"premium", finesDue: Double, phone?: String|null,
  borrowedCount: Int32, preferences: { newsletter: Boolean, genres: [String] } }

// loans
{ _id, loanId: Int32, memberId: ObjectId, memberNo, branch,
  status: "active"|"returned"|"overdue", checkedOutAt: ISODate,
  items: [{ isbn, title, dueDate: ISODate, returnedAt?: ISODate, renewals: Int32, lateFee: Double }],
  totalFees: Double }

// holds
{ _id, isbn, memberNo, branch, requestedAt: ISODate }

// branches
{ _id: "Central", city, openHours: { mon: "09:00-18:00", …, sun: "closed" }, seats: Int32, opened: Int32 }

// counters
{ _id: "libraryCard", seq: Int32 }
```
About 100 books are real, well-known works (page counts approximate); the rest have generated titles and fictional authors. Members, emails, phone numbers (`(555) 01xx-xxxx`) and addresses are fictional (`example.com`, invented cities such as "Riverton").

**Teaching traps built into the data** (`generate.ts` refuses to write the dataset if one is missing, and `content:test` checks the challenges that rely on them):
- `authors` is an array: 175 books are co-written and 41 have exactly three authors, so `{ authors: "Frank Herbert" }` (element match), `$all`, `$size` and `"authors.1": { $exists: true }` all have data. `dirty_books` has 44 legacy rows with a single `author` string instead.
- Every `_id` is an ObjectId whose timestamp equals the book's `addedAt`, so `getTimestamp()` gives a meaningful date (L1B-09, L1S-11).
- Several books have **exactly** 200 pages, so `$lt` and `$lte` give different counts (266 vs 279) (L2-01).
- Some damaged books already have `repairFee` and some don't, including Hilltop books of both kinds (L4-09, L4-10).
- Some Central books already have `loanPeriodDays: 21`, so `modifiedCount < matchedCount` (L4-11).
- `members.address` has several fields in a fixed order, so a whole-sub-document match fails (L5-12).
- Loan items with ≥ 3 renewals are never already returned, so the two-identifier update in L5-13 has no conflicting element.
- Books with tied lowest ratings exist (scores are whole numbers 1–5), so the value-based answer to L6-10 removes both. Exactly one rating has an impossible score of 6 (L5-09).
- Members' `phone` is a string, `null` or missing, so `{ phone: null }` (399) matches more than `{ phone: { $type: "null" } }` (L1S-10, L3-07).
- Some ratings have `text` and some don't (L6-11).

### 10.3 Indexes on the Library DB
Fixed indexes for shared read performance: `books { isbn: 1 }` (unique), `books { genre: 1, year: -1 }`, `books { authors: 1 }` (multikey), `starter_books`/`workshop_books { isbn: 1 }` (unique), `members { memberNo: 1 }` (unique), `loans { loanId: 1 }` (unique), `loans { memberId: 1 }`, `loans { "items.isbn": 1 }`, `holds { isbn: 1, requestedAt: 1 }`. `catalog_large` deliberately has only `_id`, so players create indexes on their scratch copy in Level 7. Write-mode copies get only `_id` plus the challenge's `indexes`; the library's indexes are not copied.

### 10.4 Generating, ingesting and versioning
```bash
pnpm library:up          # start the library container (docker compose, mongo:8.2)
pnpm library:generate    # write packages/library/dataset/*.json + manifest.json
pnpm library:ingest      # JSON → library_2026_1 (add -- --dry-run to validate only)
pnpm library:verify      # prove the DB matches the files and the app user is read-only
```

- **Generate** (`src/generate.ts`): writes one canonical Extended JSON file per collection (exact Int32/Double/ObjectId/Date types, one document per line) and `manifest.json` with each file's count and SHA-256 fingerprint. It uses a seeded PRNG, so the same seed always produces identical files. ObjectIds embed the document's own date.
- **Ingest** (`src/ingest/`) is a staged pipeline. Each `<collection>.json` (array) or `<collection>.jsonl` (one document per line) in the input folder becomes a collection, so the same pipeline can load hand-written JSON (`--dir ./my-json --db library_custom`).
  1. **discover** the JSON files
  2. **parse** canonical or relaxed Extended JSON
  3. **validate** every document against a strict zod schema per collection: types, enums, valid ISBN-13 check digits, emails, `available ≤ copies`, no duplicate authors or `_id`s. `dirty_books` only needs an `_id`, and unknown collections get a warning instead of a schema.
  4. **relations**: every loan's member, book and branch, every hold's book and member, every book's branch and every rating's member must exist
  5. **integrity**: counts and fingerprints must match `manifest.json`
  6. **prepare** the target database. An already-complete database with the same dataset is skipped. A database without the commit marker (an interrupted run) is dropped. A different dataset needs a new database name or `--force`.
  7. **load** in batches of 1,000
  8. **index** (§10.3)
  9. **reader user**: create or update `library_reader` with `read` on this database only
  10. **commit**: write `meta` last, as the completion marker
  11. **post-check** document counts
- **Verify** (`src/verify.ts`): connects as `library_reader` with `LIBRARY_URI`, exactly as the game server will. It re-fingerprints every collection against `manifest.json`, checks the indexes, and confirms that a write attempt is rejected (`Unauthorized`).
- **New dataset version = new database.** The old one stays until no running server uses it. A deploy switches `LIBRARY_DB_NAME` to the new version together with content built for it, so a server and its content always agree.

---

## 11. Backend API

Base path `/api`. JSON in and out. Request bodies are validated with zod. Errors use `{ error: { code, message, details? } }`. Every request carries the signed session cookie, which the server issues on first contact (§14).

| Method & path | Purpose | Notes |
|---|---|---|
| `GET /levels` | Levels and challenges (no solutions) | Progress is merged in by the browser |
| `GET /challenges/:id` | Story, task, starter, mode, `allowedMethods`, `sqlEquivalent`, hint count, data preview | Never sends `reference` or `checks` |
| `POST /challenges/:id/start` | Write mode: seed the sandbox. Both modes: return the first 50 docs per collection. | |
| `POST /challenges/:id/run` | `{ code }` → `{ outputs[], collectionsAfter, deleted, durationMs }` | Not graded |
| `POST /challenges/:id/submit` | `{ code }` → `{ passed, stars, xpGained, feedback, diff, concept?, alternatives? }` | `concept` and `alternatives` only on pass; the browser saves the result |
| `POST /challenges/:id/hint` | `{ index: 0..2 }` → `{ hint }` | Recorded in the session's memory for star calculation |
| `POST /challenges/:id/reset` | Re-seed the sandbox and clear tombstones | Write mode only |
| `POST /challenges/:id/restore` | `{ collection, _id }` removes one tombstone | Write mode, Run state only |
| `POST /playground/run` | `{ code }` | Read mode until the first write, then the player's copy |
| `POST /playground/reset` | Drop the copy, back to read mode | |
| `POST /workshops` | `{ pin, title, pacing, variant: "20"\|"15", leaderboard, sqlDefault }` → `{ code, joinUrl, qrSvg }` | Requires the facilitator PIN; sets the facilitator-key cookie |
| `GET /workshops/:code` | Public info: title, status, pacing, participant count | |
| `POST /workshops/:code/join` | `{ nickname, showSql }` → participant + workshop snapshot | Nickname must be unique in the workshop |
| `GET /workshops/:code/stream` | SSE: timer, unlocks, broadcast hints, pause/resume, end, leaderboard | Players and projector |
| `GET /workshops/:code/dashboard` | Roster, funnel, error classes, timer | Facilitator key required |
| `GET /workshops/:code/dashboard/stream` | SSE: joins, solves, skips, stuck flags | Facilitator key required |
| `POST /workshops/:code/control` | `{ action: "start"\|"pause"\|"resume"\|"unlock"\|"extend"\|"broadcastHint"\|"end"\|"removeParticipant", challengeId?, hintIndex?, participantId? }` | Facilitator key required |
| `POST /workshops/:code/challenges/:id/skip` | Reveals the solution, records 0 points | Allowed after target + 60 s |
| `GET /workshops/:code/export.csv` | nickname, points, solved count | Facilitator key required, after End |
| `GET /healthz` | Liveness | |
| `GET /readyz` | Pings the Library DB and scratch engine; checks `datasetVersion` | |
| `GET /admin/active-workshops` | Count of running workshops | Requires `ADMIN_TOKEN`; used by the deploy script |

**Example: `POST /challenges/L1S-07/submit` response (fail)**
```json
{
  "passed": false,
  "feedback": [
    "Only 1 of 49 reference books changed. updateOne stops at the first match."
  ],
  "diff": { "books": { "changed": [{ "_id": "…", "field": "loanPeriodDays", "expected": 7, "actual": 21 }] } },
  "output": "{\n  acknowledged: true,\n  insertedId: null,\n  matchedCount: 1,\n  modifiedCount: 1,\n  upsertedCount: 0\n}"
}
```

---

## 12. Where Data Lives

There are exactly three places. None of them is a writable application database.

### 12.1 Library DB (MongoDB, shared, read-only to the app)
The library collections described in §10. The server never writes to it.

### 12.2 Server memory (lost on restart)
```ts
// Sandbox registry, keyed by session ID
sessions: Map<sessionId, {
  createdAt, lastSeenAt,
  sandbox?: { db: "sbx_ab12…", challengeId, lastUsedAt,
              tombstones: Map<collection, Set<ObjectIdHex>> },   // emulated deletes (§6.9), max 5,000
  playgroundMode: "read" | "write",
  attempts: Map<challengeId, { submits: number, hintsUsed: number }>,   // for star calculation
  workshop?: { code, participantId },
}>
// idle sessions removed after SESSION_TTL_MINUTES

// Library cache
libraryCache: Map<collection, Document[]>   // loaded at boot, read-only

// Workshops, keyed by join code
workshops: Map<code, {
  title, facilitatorKeyHash, pacing: "self"|"facilitator", variant: "20"|"15", challengeIds: string[],
  status: "lobby"|"running"|"paused"|"ended",
  startedAt?, pausedTotalMs, pausedAt?, extendedMs, unlockedIndex,
  settings: { leaderboard, sqlDefault, maxParticipants },
  participants: Map<participantId, {
    sessionId, nickname, showSql, joinedAt, lastSeenAt,
    currentChallengeId, challengeStartedAt, failedStreak, points,
    results: [{ challengeId, status: "solved"|"skipped", ms, earlyHints, points }] }>,
  errorClassCounts: Map<challengeId, Map<errorClass, number>>,
  createdAt, endedAt?,
}>
// ended workshops removed after 2 h; never-started workshops after 12 h

// Rate-limit counters (express-rate-limit memory store)
```

### 12.3 Browser `localStorage` (per player, per browser)
```ts
crudquest.progress.v1 = {
  version: 1,
  settings: { track: "beginner"|"sql"|null, showSqlEquivalents, theme },
  challenges: { [challengeId]: { stars, solved, bestCode, firstSolvedAt, updatedAt } },
  workshop: { graduated: boolean, lastPoints?: number },
  badges: string[],
}
crudquest.drafts.v1 = { [challengeId]: string }   // unsent editor text
```
- Every read and write is wrapped in try/catch. If storage is unavailable (private window, blocked site data), the game still works for the session and shows "Progress won't be saved in this browser".
- **Export/Import:** the progress object as a downloadable `crudquest-progress.json`, validated with zod on import.

---

## 13. Frontend

Location: `apps/web`.

### Routes
| Route | Screen |
|---|---|
| `/` | Home: Continue, Level map, Workshop card, Playground, Profile |
| `/levels/:level` | Level detail: challenge list, stars, track switch (L1) |
| `/play/:challengeId` | Challenge screen |
| `/playground` | Free-play |
| `/profile` | XP, rank, badges, settings, export/import progress |
| `/join` | Enter workshop code + nickname |
| `/w/:code` | Workshop player view: the challenge screen plus countdown, target-time ring, auto-hints, Skip button |
| `/w/:code/screen` | Projector view |
| `/facilitator` | Create a workshop (PIN) |
| `/facilitator/:code` | Live facilitator dashboard |
| `/atlas` | Take it to Atlas: setup steps and "same skill, real data" list (§4B) |
| `/dev/challenge/:id` | Authoring preview (dev builds only) |

### Challenge screen layout (desktop)
```
┌──────────── Header: Level 1 · Track SQL ▾ · ⭐⭐☆ · XP 320 ─────────────┐
├──────────────┬──────────────────────────────────┬───────────────────────┤
│ Story        │  Editor (CodeMirror, mongosh)    │ Data viewer           │
│ Task         │                                  │ 🔒 Shared library  or │
│ SQL panel*   │                                  │ ✏️ Your copy          │
│ Rosetta*     │                                  │ [Before][Now][Diff]   │
│ Hints [1][2][3]                                 │ [Deleted]             │
│              ├──────────────────────────────────┤  books (1200)         │
│              │ Shell output (mongosh style)     │  { _id: …, title: …}  │
│              │ library> db.books.find(...)      │                       │
│              │ [ { ... } ]   Type "it" for more │                       │
├──────────────┴─────── [Reset] [Run ⌘↵] [Submit ⌘⇧↵] ───────────────────┤
└─────────────────────────────────────────────────────────────────────────┘
* SQL track / setting only
```
- **Mobile:** tabs for Task | Code | Output | Data, with Run/Submit as a sticky bottom bar.
- The shell output uses a `library>` prompt and a monospace font, looking like mongosh.
- The **data viewer** has expandable JSON trees and a document count. Its badge shows **🔒 Shared library (read-only)** in read mode or **✏️ Your copy** in write mode. The Diff tab highlights changes made by the last Submit. The **Deleted** tab lists documents removed by emulated deletes, greyed out, with **Restore** in Run mode (§6.9). Read-mode challenges hide Before/Diff/Deleted and Reset.
- The task panel starts with the **Learning objective**. After 2 failed Submits, a **Common mistakes** drawer opens below the hints.
- The **Result modal** shows stars, XP, the outcome line, the concept card, alternative solutions, an optional **Prove it** step, and Next / Retry for 3 stars.

### Editor features
- mongosh-flavored JS highlighting.
- **Autocomplete:** `db.` → the challenge's collection names; `db.books.` → `allowedMethods`; after `$` → query or update operators depending on context (filter vs update arg), each with a one-line description and docs link.
- Bracket matching, auto-close, format on `Shift+Alt+F` (prettier standalone).
- **Shell history:** ↑/↓ cycle through previous runs when the cursor is on the first or last line.
- Inline error markers from the executor's line/column.

### State
- **TanStack Query** for server data: levels, challenges, run/submit calls.
- **Zustand** for UI state and for **progress**, persisted to `localStorage` (§12.3) through a storage adapter that never throws.

### Accessibility & i18n
- Full keyboard play. Run results are announced through an `aria-live` region. Color is never the only signal (diffs also use +/− markers). WCAG AA contrast in light and dark themes.
- All UI strings go in `apps/web/src/i18n/en.json` so the game can be translated later. Challenge content stays English for v1.

---

## 14. Sessions & Facilitator Access

There are no user accounts in v1.

- **Session:** on first contact the server issues a random 128-bit session ID in a signed cookie (`sid`; `HttpOnly; SameSite=Lax`, plus `Secure` when hosted). The session's state lives in server memory (§12.2). If the server restarts, the player gets a new session and sandbox; progress in the browser is unaffected.
- **Facilitators:** creating a workshop requires `FACILITATOR_PIN`. The creator receives a random **facilitator key** (cookie scoped to `/api/workshops/<code>` and `/facilitator/<code>`); dashboard, control and export calls require it. The server stores only its hash.
- **Workshop players:** nickname only, tied to their session.
- **CSRF:** all mutating endpoints require the `X-CrudQuest: 1` header plus `SameSite` cookies, and CORS allows only the site origin.

| | Local mode (`APP_MODE=local`) | Hosted mode (`APP_MODE=hosted`) |
|---|---|---|
| Cookies | `SameSite=Lax` | `Secure; HttpOnly; SameSite=Lax` |
| Facilitator PIN | Optional (empty = facilitator pages open on localhost only) | Required |
| Rate limits | Relaxed | Enforced |
| Library DB | Docker `mongo:8.2` or in-memory, ingested locally | Atlas cluster, seeded by an operator |
| Scratch engine | `MongoMemoryReplSet` (`pnpm dev`) or `scratch` container | `scratch` sidecar container on `tmpfs` |

---

## 15. Security & Abuse Prevention

Threat model: anonymous internet users submitting arbitrary text to a server that talks to MongoDB.

| Risk | Mitigation |
|---|---|
| Code execution on the server | No `eval`/`vm`. acorn AST + allowlist interpreter (§6). Fuzz-tested. |
| Changing the shared library | Three layers: read-mode challenges allow only read methods; writes are only ever routed to the scratch engine; the Library DB user has only the `read` role. `pnpm library:verify` runs in CI and on a schedule in production. |
| Heavy queries on the shared library | `maxTimeMS` 1000 in read mode, results streamed in batches of 20, per-session mutex, process-wide concurrency cap, rate limits. |
| Reaching other players' copies | Sandbox DB name derived from the session on the server only; `getSiblingDB`/`use` blocked. |
| Scratch engine exposure | Bound to a private network/localhost only; never published. |
| Heavy queries / DoS | `maxTimeMS` 2000 in write mode, op/doc caps, rate limits: **30 runs/min, 10 submits/min per session, 300 req/min per IP**, `SANDBOX_MAX_ACTIVE`. |
| Storage abuse | Sandbox quotas (§7), idle cleanup, small seeds. |
| Destructive commands | Deletes are emulated and never remove data (§6.9); `drop()`/`dropDatabase()` are blocked. |
| Regex DoS | Runs inside MongoDB under `maxTimeMS`. Source length capped at 10 KB. |
| Prototype pollution | Reject `__proto__`, `constructor`, `prototype` keys; build objects with `Object.create(null)` before converting to BSON. |
| XSS | Shell output and docs rendered as text, never HTML. Story markdown is rendered with a sanitizer (`rehype-sanitize`). Strict CSP via `helmet`. |
| Workshop join-code guessing | 6 characters from a 31-symbol alphabet (no 0/O/1/I/L); join attempts rate-limited to 10/min per IP; codes stop accepting joins once the workshop ends. |
| Offensive nicknames | Profanity filter on join; the facilitator can remove a participant from the dashboard. |
| Facilitator-only actions | Every dashboard, control and export call checks the facilitator key for that workshop. PIN attempts are rate-limited to 5/min per IP. |
| Secrets | `LIBRARY_URI` (read-only user), `SESSION_SECRET`, `FACILITATOR_PIN`, `ADMIN_TOKEN` from env or a secret manager only. `LIBRARY_ADMIN_URI` is never given to the running server. `.env` is git-ignored. |
| Privacy | The server stores no player data on disk. Submitted code is not logged. Progress stays in the player's browser. |

Security tests: a parser fuzz suite (§20), an "escape attempts" corpus (`test/escape/*.js`), a "library stays unchanged" check, plus a dependency audit in CI.

---

## 16. Configuration

All configuration comes from environment variables, validated at boot with zod. The server refuses to start if any are invalid.

| Variable | Local default | Hosted example | Description |
|---|---|---|---|
| `APP_MODE` | `local` | `hosted` | Switches cookies, PIN requirement and limits |
| `PORT` | `3000` | `8080` | HTTP port |
| `PUBLIC_URL` | `http://localhost:3000` | `https://crudquest.example.com` | For CORS and join links/QR codes |
| `LIBRARY_URI` | *(empty → start an in-memory library and seed it)* | Atlas URI with the `library_reader` user | Shared read-only Library DB |
| `LIBRARY_DB_NAME` | `library_2026_1` | `library_2026_1` | Versioned database name (§10.4) |
| `LIBRARY_ADMIN_URI` | — | — | **Seed script only**; never set on the server |
| `SCRATCH_URI` | *(empty → `MongoMemoryReplSet`)* | `mongodb://scratch:27017/?replicaSet=rs0` | Throwaway scratch engine |
| `SESSION_SECRET` | random per boot | 32+ byte secret | Cookie signing |
| `SESSION_TTL_MINUTES` | `480` | `240` | Idle session cleanup |
| `SANDBOX_TTL_MINUTES` | `240` | `120` | Idle sandbox cleanup |
| `SANDBOX_MAX_ACTIVE` | `200` | `1000` | Cap on live sandboxes |
| `EXEC_MAX_TIME_MS_READ` | `1000` | `1000` | Read-mode time cap (shared library) |
| `EXEC_MAX_TIME_MS_WRITE` | `2000` | `2000` | Write-mode time cap |
| `EXEC_MAX_CONCURRENCY` | `16` | `64` | Process-wide executions |
| `RATE_LIMIT_ENABLED` | `false` | `true` | |
| `FACILITATOR_PIN` | *(empty → localhost only)* | secret | Required to create workshops |
| `WORKSHOP_MAX_PARTICIPANTS` | `50` | `200` | Per-workshop cap |
| `ADMIN_TOKEN` | — | secret | For `/admin/active-workshops` |
| `LOG_LEVEL` | `info` | `info` | pino level |
| `METRICS_ENABLED` | `false` | `true` | `/metrics` endpoint |

---

## 17. Local Deployment

Three ways to run locally, all from the same repo.

### A. Zero-dependency dev mode (Node only)
```bash
pnpm install
```
```bash
pnpm dev
```
- With `LIBRARY_URI` empty, the server starts an in-memory Library DB, seeds it from `packages/library/dataset`, and connects to it with the read-only `library_reader` user, exactly as in production.
- With `SCRATCH_URI` empty, it also starts a `MongoMemoryReplSet` as the scratch engine. Binaries download once into `~/.cache/mongodb-binaries`.
- Vite dev server on `:5173`, proxying `/api` to the server on `:3000`.

### B. Docker Compose (recommended for workshops)
```bash
docker compose up --build
```
Open `http://localhost:3000`.

`docker-compose.yml`:
```yaml
services:
  library:                       # the shared, read-only Library DB (auth enabled)
    image: mongo:8.2
    environment:
      MONGO_INITDB_ROOT_USERNAME: admin
      MONGO_INITDB_ROOT_PASSWORD: ${LIBRARY_ADMIN_PASSWORD:-change-me-too}
    ports: ["127.0.0.1:27018:27017"]   # local tooling only; never published when hosted
    volumes: ["library-data:/data/db"]
    healthcheck:
      test: ["CMD", "mongosh", "--quiet", "--eval", "db.adminCommand('ping').ok"]
      interval: 5s
      retries: 20

  library-ingest:                # one-shot: JSON ingestion pipeline → library_<version> + read-only user
    build: .
    command: ["node", "packages/library/dist/ingest/cli.js"]
    environment:
      LIBRARY_ADMIN_URI: mongodb://admin:${LIBRARY_ADMIN_PASSWORD:-change-me-too}@library:27017/?authSource=admin
      LIBRARY_DB_NAME: library_2026_1
      LIBRARY_READER_PASSWORD: ${LIBRARY_READER_PASSWORD:-change-me}
    depends_on:
      library: { condition: service_healthy }

  scratch:                       # throwaway engine for players' copies
    image: mongo:8.2
    command: ["--replSet", "rs0", "--bind_ip_all"]
    tmpfs: ["/data/db:size=2g"]
    healthcheck:
      test: >
        mongosh --quiet --eval
        "try { rs.status().ok } catch (e) { rs.initiate({_id:'rs0',members:[{_id:0,host:'scratch:27017'}]}).ok }"
      interval: 5s
      retries: 20

  app:
    build: .
    environment:
      APP_MODE: local
      LIBRARY_URI: mongodb://library_reader:${LIBRARY_READER_PASSWORD:-change-me}@library:27017/library_2026_1?authSource=library_2026_1
      LIBRARY_DB_NAME: library_2026_1
      SCRATCH_URI: mongodb://scratch:27017/?replicaSet=rs0
      FACILITATOR_PIN: ${FACILITATOR_PIN:-}
    ports: ["3000:3000"]
    depends_on:
      library-ingest: { condition: service_completed_successfully }
      scratch: { condition: service_healthy }

volumes:
  library-data:
```
The `scratch` service publishes no ports. The `library` service publishes only on `127.0.0.1:27018`, for local tooling (`pnpm library:ingest`, `library:verify`, Compass); a hosted deployment never publishes it. The library runs with authentication on, and only the one-shot ingest job gets the admin credentials. The app connects as `library_reader`, so it really is read-only. The ingest job skips work if `library_<version>` already holds the same dataset. Set real passwords in `.env` for anything beyond a laptop.

### C. Bring your own Library DB (local install or Atlas)
```bash
cp .env.example .env
```
Seed it once with an admin connection string:
```bash
LIBRARY_ADMIN_URI="<admin-uri>" pnpm library:ingest
```
Then set `LIBRARY_URI` to the read-only user and start:
```bash
pnpm build && pnpm start
```

### Offline / workshop notes
- Build a single image that bundles all content and the dataset, and serve the web app from the same container.
- `pnpm local:reset` drops all `sbx_*` databases in the scratch engine. Restarting the app also clears all sessions and workshops.
- To run the 20-minute Workshop track from a laptop: set `FACILITATOR_PIN`, start with `docker compose up`, and share `http://<laptop-ip>:3000/join` with attendees on the same network (see §4A).

---

## 18. Hosted Deployment

### Infrastructure
```
        ┌──────────── CDN / TLS (e.g. Cloudflare) ────────────┐
        │                                                     │
 ┌──────▼──────────────────────────────────┐
 │ One VM or one container group (1 replica)│
 │  ┌──────────────┐   ┌──────────────────┐ │
 │  │ app (Node)   │──►│ scratch (mongod, │ │
 │  │              │   │ tmpfs, private)  │ │
 │  └──────┬───────┘   └──────────────────┘ │
 └─────────┼────────────────────────────────┘
           │ read-only user
 ┌─────────▼──────────────────┐
 │ Atlas: Library DB (M10+)   │  ← one shared library for all players
 └────────────────────────────┘
```

- **Single instance.** Sessions, sandboxes and workshops live in memory, so exactly one app replica runs. Scale **vertically**: start with 4 vCPU / 8 GB for the app and a 4 GB `tmpfs` scratch engine. Target: **500 concurrent players** with p95 run latency < 300 ms (validated with k6, §20).
- **Platform:** anything that runs two containers together with a private network and a fixed replica count of 1: a VM with Docker Compose, ECS (one task with two containers), Kubernetes (one pod with a sidecar, `replicas: 1`), or Fly Machines.
- **Container:** a multi-stage `Dockerfile`:
  1. `node:22-alpine` with pnpm, `pnpm install --frozen-lockfile`, `pnpm build` (web + server + content build + library seed script)
  2. Runtime: `node:22-alpine`, a non-root user, copy only `dist/` + production `node_modules`, `CMD ["node", "apps/server/dist/index.js"]`
- **Atlas Library cluster:**
  - Seeded once per dataset version by an operator (or a CI job) with `LIBRARY_ADMIN_URI`.
  - The app uses the `library_reader` user (`read` on `library_<version>` only), with IP access list or private endpoint.
  - Backups are optional; the dataset can always be re-seeded from the repo.
  - Alerts on connections and query targeting.
- **Restarts and deploys:** a restart clears sessions, sandboxes and workshops. Players' progress is in their browsers, and their next request gets a new session automatically. The deploy job calls `/admin/active-workshops` and **waits or aborts while a workshop is running** (override with a manual "force" input).
- **Secrets:** from the platform's secret manager.
- **Domain:** `crudquest.<your-domain>`, with `PUBLIC_URL` set to match.

### CI/CD (GitHub Actions)
1. **PR:** lint → typecheck → unit tests → library generate/verify → content validate/test/build → integration tests (memory library + scratch) → Playwright e2e → `pnpm audit` → Docker build.
2. **Merge to `main`:** build and push the image (`ghcr.io/<org>/crudquest:<sha>`) → deploy to **staging** (with its own Library DB) → smoke test (`/readyz`, auto-solve 3 challenges via API, `library:verify`).
3. **Release tag:** if `datasetVersion` changed, run `library:ingest` on production first. Then check for active workshops, promote the same image to **production** (manual approval), run the smoke test again, with automatic rollback on failure.

---

## 19. Observability

- **Logs:** `pino` JSON logs with a request ID and a hashed session ID, never raw code or nicknames.
- **Metrics** (Prometheus `/metrics` or OpenTelemetry):
  - `exec_duration_ms` (histogram, by method and mode), `exec_errors_total` (by error class), `exec_queue_wait_ms`
  - `library_query_ms`, `library_timeouts_total` (shared-library health)
  - `active_sessions`, `active_sandboxes`, `sandbox_seed_ms`, `scratch_tmpfs_used_bytes`, `janitor_dropped_total`
  - `submits_total{challenge, passed}` → **pass-rate per challenge** (flags challenges that are too hard or unclear)
  - `hints_used_total{challenge, index}`
  - `active_workshops`, `workshop_participants`, `sse_connections`
- **Dashboards:** API health, executor latency by mode, Atlas Library metrics, content funnel (drop-off per challenge), workshops.
- **Alerts:** 5xx > 1% for 5 min, p95 exec > 1 s, library timeouts spike, scratch `tmpfs` > 80%, process memory > 80%, `library:verify` failure.

---

## 20. Testing Strategy

| Layer | Tool | What |
|---|---|---|
| Executor parser/allowlist | Vitest | Every allowed node type; every rejected construct gives a clear error with line/col |
| Executor escape corpus | Vitest | `this.constructor.constructor("…")`, `__proto__`, `db.getSiblingDB("admin")`, `$where`, huge arrays, deep nesting (>100 levels), Unicode tricks. Each **must** be rejected. |
| Parser fuzzing | `fast-check` | Random JS-ish inputs must never throw an uncaught exception or execute anything |
| Formatter | Vitest golden files | Output matches captured mongosh output |
| Interpreter semantics | Vitest + memory library + scratch | Each method's return shape matches mongosh (§6.5) |
| Mode routing | Vitest | Read-mode calls hit only the library; write-mode calls hit only the scratch engine; write methods in read mode are rejected; Playground switches on first write |
| Library stays unchanged | Vitest + `library:verify` | After the whole content suite, the differential suite and the e2e run, the library's `dbHash` equals the seeded value |
| Delete emulation (differential) | Vitest + `fast-check` + scratch | Generate random command sequences mixing deletes with finds, counts, updates, upserts, inserts, bulkWrite and transactions. Run each on a real DB (real deletes) and through the emulator. Shell outputs and visible collection states must be identical, and the emulator's physical document count must never drop. |
| Grader | Vitest | Normalization rules, every check type, mistake rule matching (including each DATT troubleshooting rule in §8.4) |
| DATT coverage | `pnpm content:validate` | Every item in §24 maps to at least one existing challenge, and every challenge's `datt` tags refer to real items |
| Content | `pnpm content:test` | reference/alternatives pass, starter fails, mistakes trigger (§9) |
| API | Supertest | Sessions, rate limits, sandbox isolation (two sessions can't see each other's copies), facilitator key checks, `datasetVersion` mismatch refuses to boot |
| Browser storage | Vitest + Playwright | Progress saves and reloads; export → import round-trip; game still works when `localStorage` throws |
| E2E | Playwright | Pick a track and finish L1 (both tracks); level select; hint costs; mobile viewport; keyboard-only run |
| Load | k6 | 500 virtual users doing a run/submit mix (60% read mode, 40% write mode) for 10 min against one instance; p95 < 300 ms, error rate < 0.5%; scratch memory within budget |
| Workshop burst (load) | k6 | 200 players join within 60 s, then submit in bursts at each challenge boundary; SSE fan-out to all of them; event delivery p95 < 1 s |
| Workshop flow (E2E) | Playwright | Facilitator creates a workshop with the PIN; 3 browser contexts join; start, pause/resume, unlock next, broadcast hint, skip, end, CSV export; projector reflects each step |
| Workshop timing (play-test) | Manual, 5+ testers | Median finish ≤ 17.5 min of challenge time; nobody blocked past the Skip threshold |
| Accessibility | `@axe-core/playwright` | No serious violations on the main screens |

---

## 21. Repository Layout

```
CRUD-game/
├─ apps/
│  ├─ web/                      # React + Vite frontend
│  │  ├─ src/
│  │  │  ├─ routes/             # Home, LevelMap, Challenge, Playground, Profile,
│  │  │  │                      # Join, WorkshopPlay, ProjectorScreen, Facilitator, FacilitatorDashboard
│  │  │  ├─ components/         # Editor, ShellOutput, DataViewer, DiffView, DeletedTab, HintBar,
│  │  │  │                      # TrackPicker, RosettaPanel, SqlPanel, ResultModal, StarRating
│  │  │  ├─ editor/             # CodeMirror setup, mongosh completions, operator docs
│  │  │  ├─ progress/           # localStorage adapter, export/import, XP/rank/badge calculation
│  │  │  ├─ api/                # typed API client (shared types)
│  │  │  ├─ store/              # Zustand stores
│  │  │  └─ i18n/
│  │  └─ index.html
│  └─ server/                   # Express backend
│     └─ src/
│        ├─ index.ts            # boot: config → library check → scratch → routes → static web
│        ├─ config.ts           # zod env schema
│        ├─ db/                 # library (read-only) + scratch connections, memory-server bootstrap
│        ├─ routes/             # challenges, levels, playground, workshops, admin, health
│        ├─ services/           # content, library cache, session registry
│        ├─ sandbox/            # seed, reset, quotas, janitor
│        ├─ workshop/           # in-memory store, timer, scoring, stuck detection, SSE hub, CSV export
│        └─ middleware/         # session cookie, rate-limit, csrf, error handler, request-id
├─ packages/
│  ├─ executor/                 # preprocess, parser, allowlist, interpreter, mode routing,
│  │  │                         # delete emulation, shell objects, formatter
│  │  └─ test/                  # unit, golden, escape corpus, fuzz, delete differential
│  ├─ grader/                   # checks, normalization, diff, mistake rules
│  ├─ library/                  # the shared Library DB
│  │  ├─ src/generate.ts        # deterministic dataset generator (+ words.ts, random.ts)
│  │  ├─ dataset/               # <collection>.json (canonical EJSON) + manifest.json
│  │  ├─ src/ingest/            # JSON ingestion pipeline: cli, pipeline stages, zod schemas
│  │  └─ src/verify.ts          # fingerprint, index and read-only checks as library_reader
│  ├─ content/
│  │  ├─ src/schema.ts
│  │  ├─ src/levels/1-beginner/ L1B-01.ts …
│  │  ├─ src/levels/1-sql/      L1S-01.ts …
│  │  ├─ src/levels/2/ … 7/
│  │  ├─ src/levels/workshop/   W-01.ts … W-08.ts, W-BOSS.ts, W-B1.ts … W-B3.ts
│  │  ├─ src/concepts/          # concept card markdown
│  │  ├─ src/coverage/          # datt-module3.ts (§24)
│  │  └─ scripts/               # validate.ts, test.ts, build.ts
│  └─ shared/                   # shared TS types (API DTOs, Challenge, Progress)
├─ e2e/                         # Playwright specs
├─ load/                        # k6 scripts
├─ docker-compose.yml
├─ Dockerfile
├─ .env.example
├─ AUTHORING.md
├─ FACILITATOR.md               # run sheet for the 20-min Workshop track
├─ README.md
├─ package.json / pnpm-workspace.yaml / tsconfig.base.json
└─ .github/workflows/ci.yml, deploy.yml
```

---

## 22. Build Phases & Acceptance Criteria

### Phase 0: Project setup
- pnpm monorepo, TS configs, ESLint/Prettier, Vitest, CI skeleton, `.env.example`, Dockerfile stub.
- **Done when:** `pnpm lint && pnpm test && pnpm build` pass in CI on an empty app.

### Phase 1: Library DB + executor core
- `packages/library`: dataset generator, dataset files, JSON ingestion pipeline (with the read-only user), `verify`. **Done:** 14,702 documents ingested into `library_2026_1` and verified.
- Executor: preprocessor, acorn parse, allowlist, interpreter for `find/findOne/insertOne/insertMany/updateOne/updateMany`, emulated `deleteOne/deleteMany` with tombstones and `visible()` wrapping (§6.9), read/write mode routing, cursor methods, BSON helpers, formatter, safety filter.
- Escape corpus + fuzz tests.
- **Done when:** golden tests match mongosh output for 30 sample commands, the escape corpus is 100% rejected, the delete differential suite passes, and `library:verify` shows the library unchanged after the whole executor test suite.

### Phase 2: Server, scratch engine, local mode
- Config, library connection + cache + version check, scratch engine bootstrap, sandbox seed/reset/submit-scratch, session cookie and in-memory registry, `/run`, `/submit`, `/start`, `/reset`, `/restore`.
- **Done when:** `pnpm dev` starts with no setup, and `curl` can run and submit L1B-01 (read mode) and L1B-04 (write mode).

### Phase 3: Grader + content pipeline
- All check types, normalization, diffs, mistake rules. Content schema plus validate/test/build scripts against the seeded library.
- Author **Level 1, both tracks** (24 challenges).
- **Done when:** `pnpm content:test` is green for all L1 challenges.

### Phase 4: Frontend game loop
- Home, level map, track picker, challenge screen (editor, shell output, data viewer with read/write badges, diff, Deleted tab), hints, stars and XP, result modal, settings, SQL panel + Rosetta panel, mobile layout, `localStorage` progress with export/import.
- **Done when:** Playwright completes L1 Beginner and L1 SQL end to end, progress survives a reload, and axe finds no serious issues.

### Phase 4b: Workshop track
- `workshop_books` data, W-01…W-08 + Boss + 3 bonus challenges, `seedAfter` chaining in `content:build`.
- Workshop player view (countdown, target ring, auto-hints, Skip), points scoring, solo mode.
- Facilitator create (PIN) / dashboard / controls, projector view, join flow, in-memory workshop store, SSE hub, CSV export.
- **Done when:** the workshop Playwright flow passes; a 50-player local session on `docker compose` runs without errors; play-testers finish within the timing target (§20).

### Phase 5: Content Levels 2–5
- Add `dirty_books` to the library. Author L2–L5 (47 challenges). Operator autocomplete with docs. Prove-it steps, Common mistakes drawer, Run-twice notice.
- **Done when:** content tests are green, and 3 internal play-testers can finish each level and report clear feedback.

### Phase 6: Advanced features & Levels 6–7
- Sessions/transactions in the executor, `bulkWrite` (both with delete emulation: staged tombstones, split bulk ops), `findOneAndDelete`, indexes on scratch copies, `explain` checks, pipeline updates with the expression allowlist (§6.4), `catalog_large`. Author L6–L7. Playground with copy-on-first-write. The `/atlas` page with the "same skill, real data" list.
- **Done when:** L7 transaction and explain challenges pass with both the in-memory scratch engine and the Docker `scratch` container.

### Phase 7: Hosted mode
- Hosted cookie settings, rate limits, CSRF, facilitator PIN + keys, sandbox quotas and `SANDBOX_MAX_ACTIVE`, Atlas Library seeding job, metrics, deploy job with the active-workshop check, CI/CD to staging and prod.
- **Done when:** the k6 tests meet the targets (§18, §20) on one instance, the isolation and "library unchanged" tests pass, and staging smoke tests run on each merge.

### Phase 8: Polish & launch
- Hosted workshop scale test (200-player burst, §20), README + AUTHORING docs, a facilitator guide (`FACILITATOR.md`: run sheet, talking points per challenge, troubleshooting), a content tuning pass using pass-rate metrics from a beta, badges, dark theme.
- **Done when:** a fresh machine goes from `git clone` to a playable game with `docker compose up` in under 5 minutes, and the public beta launches.

---

## 23. Future Ideas
- **Accounts and a global leaderboard:** add a small writable app database for users and progress, sign-in (GitHub/Google), and cross-device sync. This would also allow running several server instances.
- Daily challenge and streaks.
- A "Fix my query" mode: the player is given a broken query and must debug it.
- An aggregation framework expansion pack (Levels 8–10) on the same library data.
- Driver-syntax views (Node/Python) shown next to mongosh after a pass.
- Classroom mode: teacher-assigned levels and class progress reports.
- Localization of challenge content.
- Allowing arrow functions in a restricted form so `session.withTransaction(() => …)` works.

---

## 24. Appendix: DATT Module 3 Coverage

Source: *Developer Advocate Technical Training, Module 3: CRUD, Supplementary Exercise & Practical Guide* (2026 Edition), which runs three exercises on the Atlas `sample_training` dataset. The game teaches the same skills on its own library data. This table is stored as `packages/content/src/coverage/datt-module3.ts`, and `content:validate` fails if any row has no existing challenge.

| Item ID | Guide topic | Where the game covers it |
|---|---|---|
| `setup.atlas` | Free M0 cluster, Project Owner access, Load Sample Dataset, wait ~5 min | §4B `/atlas` page (outside the game; nothing to execute) |
| `setup.connect` | Connect with mongosh (`--apiVersion 1`) or the Atlas web shell | §4B `/atlas` page |
| `setup.confirm` | `use`, `show collections`, `countDocuments()` to confirm the data loaded | L1B-00, L1S-00 |
| `setup.objectid` | `_id` is a 12-byte ObjectId (4-byte timestamp, 5-byte random, 3-byte counter), not a UUID; assigned automatically | L1B-09, L1S-11 |
| `ex1.part1` | Count with `$lte`; "65 or less" means inclusive | L2-01 ⚠️ |
| `ex1.count` | `find().count()` vs `countDocuments()` | L2-08; deprecated `count()` prints a warning (§6.3) |
| `ex1.part2` | Same result with `$or` and with `$in` | L3-09 (also L2-03, L3-01) |
| `ex1.part3` | Filtered maximum: filter + `sort(-1)` + `limit(1)`; no `max()` operator | L2-09 |
| `ex1.validation` | Compare the `$lt` count with `$lte`; check the top result with `limit(3)` | Prove-it steps on L2-01 and L2-09 |
| `ex1.errors` | `count` not a function; `$in`/`$or` without an array; `$lt` vs `$lte`; `sort` inside `find()`; querying the wrong database | §8.4 global rules; wrong database can't happen because each challenge maps its own collections (§6.3) |
| `ex1.optional` | `$expr` comparing two fields with `$subtract` | L6-06 |
| `ex2.part1` | `updateMany` + `$set` to change a value on all matches | L1S-07, L4-11, W-06 |
| `ex2.counts` | Reading `matchedCount` vs `modifiedCount` | L4-11 ⚠️ |
| `ex2.part2` | `$set` adds a new field; schema evolves without a migration | L4-09, W-06 |
| `ex2.part3` | `$inc` only where the field exists (`$exists: true` guard) with a dot-path filter | L4-10 ⚠️ |
| `ex2.validation` | `countDocuments` checks after each update | Prove-it steps on L4-09, L4-10, L4-11 |
| `ex2.errors` | Missing `$exists` guard; `updateOne` instead of `updateMany`; embedded-document match instead of dot path; running `$inc` twice | L4-10, L1S-07, L5-12 ⚠️, L4-12 ⚠️ + Run-twice notice |
| `ex2.optional` | Pipeline update: raise by 10% with `$multiply` | L4-12 (pipeline alternative accepted) |
| `ex3.part1` | `$[elem]` + `arrayFilters` + `$mul` on matching array elements only | L5-11, L5-13 |
| `ex3.arrayfilters` | Identifier binding; several identifiers in one update; independence from the outer query; outer query for index use; any query operator in `arrayFilters` | L5-11 (concept card), L5-13 |
| `ex3.part2` | Pipeline update computing a field from an array (`$avg`) | L6-09 |
| `ex3.part2.alt` | Why not read every doc and `updateOne` each one | L6-09 concept card |
| `ex3.part3` | Remove the lowest element with `$filter` + `$min`; `$field` vs `$$var`; the tie edge case | L6-10 ⚠️ |
| `ex3.validation` | Spot-check documents; total count unchanged after updates | Prove-it step on L6-10 |
| `ex3.errors` | Identifier mismatch; plain object instead of `[ ]` for a pipeline; `$` vs `$$`; non-idempotent `$mul`/`$filter` updates | §8.4 global rules, Run-twice notice |
| `ex3.optional` | `$avg` over `$map` of `$filter` (average a subset) | L6-11 (optional) |
| `structure` | Objective → commands → validation → common errors → outcome → optional challenge | §4 "Learning aids on every challenge" |
| `habit` | Static, versioned dataset; record and validate your own numbers | §4B, §10.4 |
| `drivers` | "Works the same from any driver" | Intentionally not covered (mongosh only); see §23 |
