# CRUD Quest

A browser game for learning MongoDB CRUD by writing `mongosh` queries against a library dataset.

## Project status

The library dataset, restricted query executor, local server, free playground, and the first Beginner
and SQL lessons are in place. The Beginner path now includes isolated insert, update, and delete
challenges. The remaining Level 1 content, saved progress, and workshop track are still being built.

## Start the web app

Requires Node.js 22 or newer and pnpm. The local server loads the checked-in dataset into a
read-only in-memory Library DB and starts an isolated scratch replica set on first run. MongoDB 8.2
binaries are downloaded by `mongodb-memory-server` once and cached locally.

```sh
pnpm install
pnpm dev
```

The web app runs on `http://localhost:5173`, and its API is served by the local server on port 3000.
The Playground starts in read mode and creates a private scratch copy when the first write query runs.
The guided lessons start at `/learn?track=beginner` or `/learn?track=sql`.

## Build sequence

1. Establish the pnpm workspace and web entry point.
2. Generate and verify the versioned library dataset; expose it to the app as read-only.
3. Implement a restricted `mongosh` parser and interpreter, then route writes to isolated scratch copies.
4. Build the content schema, outcome-based grader, and the first lessons in both Level 1 tracks.
5. Finish Level 1, then build the full challenge loop and browser-based progress.
6. Add the workshop, advanced levels, local deployment, and hosted hardening.

The full product requirements and acceptance criteria are in [BUILD_PLAN.md](BUILD_PLAN.md).

## Non-negotiable data boundary

Player reads use the shared library, whose app connection has read-only permissions. Inserts and
updates run in a disposable scratch copy. Deletes are emulated with tombstones. Player progress
stays in the browser; the server does not persist player data.
