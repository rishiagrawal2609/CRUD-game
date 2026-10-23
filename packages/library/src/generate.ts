/**
 * Generates the Library dataset as Extended JSON files in packages/library/dataset/.
 * Output is deterministic: the same RANDOM_SEED always produces identical files.
 *
 *   pnpm library:generate
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Double, Int32, ObjectId, type Document } from 'mongodb';
import {
  ANCHOR_DATE,
  COUNTS,
  DATASET_DIR,
  DATASET_VERSION,
  FLAGSHIP_BRANCHES,
  RANDOM_SEED,
  WORKSHOP_TARGET_ISBN,
} from './config.js';
import { writeCollectionFile, type Manifest } from './ejson-files.js';
import { Rng } from './random.js';
import {
  BRANCH_PREFIXES,
  BRANCH_SUFFIXES,
  FIRST_NAMES,
  GENRE_NOUNS,
  GENRES,
  LANGUAGES,
  LAST_NAMES,
  MEMBER_CITIES,
  PLACE_WORDS,
  PUBLISHERS,
  REAL_BOOKS,
  REFERENCE_PREFIXES,
  REFERENCE_TOPICS,
  REVIEW_SNIPPETS,
  STREET_NAMES,
  TAGS_BY_GENRE,
  TITLE_ADJECTIVES,
  type Genre,
  type RealBook,
} from './words.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysBefore = (days: number) => new Date(ANCHOR_DATE.getTime() - days * DAY_MS);
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);
const money = (value: number) => new Double(Math.round(value * 100) / 100);
const pad = (n: number, width: number) => String(n).padStart(width, '0');
const memberNo = (n: number) => `M-${pad(n, 4)}`;

/** ObjectIds whose embedded timestamp is a chosen date, so `getTimestamp()` is meaningful (L1B-09). */
class IdFactory {
  private counter = 0;
  constructor(private readonly rng: Rng) {}

  at(date: Date): ObjectId {
    const bytes = Buffer.alloc(12);
    bytes.writeUInt32BE(Math.floor(date.getTime() / 1000), 0);
    this.rng.bytes(5).copy(bytes, 4);
    bytes.writeUIntBE(this.counter++ & 0xffffff, 9, 3);
    return new ObjectId(bytes);
  }
}

const isbnCheckDigit = (twelveDigits: string) => {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(twelveDigits[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
};

const isbn10From = (isbn13: string) => {
  const core = isbn13.replace(/-/g, '').slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * Number(core[i]);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? 'X' : String(check));
};

const usedIsbns = new Set<string>([
  WORKSHOP_TARGET_ISBN,
  ...REAL_BOOKS.flatMap((b) => (b.isbn ? [b.isbn] : [])),
]);

function newIsbn(rng: Rng): string {
  for (;;) {
    const group = rng.pick(['0', '1']);
    const publisher = String(rng.int(1000, 9999));
    const title = String(rng.int(1000, 9999));
    const isbn = `978-${group}-${publisher}-${title}-${isbnCheckDigit(`978${group}${publisher}${title}`)}`;
    if (!usedIsbns.has(isbn)) {
      usedIsbns.add(isbn);
      return isbn;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------------------------

function branchNames(rng: Rng): string[] {
  const combos = BRANCH_PREFIXES.flatMap((p) => BRANCH_SUFFIXES.map((s) => `${p}${s}`));
  return [...FLAGSHIP_BRANCHES, ...rng.sample(combos, COUNTS.branches - FLAGSHIP_BRANCHES.length)];
}

function pickBranch(rng: Rng, names: string[]): string {
  const choice = rng.weighted([
    ['Central', 22],
    ['Riverside', 17],
    ['Hilltop', 16],
    ['other', 45],
  ] as const);
  return choice === 'other' ? names[rng.int(FLAGSHIP_BRANCHES.length, names.length - 1)] : choice;
}

function generateBranches(rng: Rng, names: string[]): Document[] {
  return names.map((name, i) => {
    const flagship = i < FLAGSHIP_BRANCHES.length;
    const weekday = rng.pick(['09:00-18:00', '09:30-17:30', '10:00-19:00', '08:30-20:00']);
    return {
      _id: name,
      city: flagship ? 'Riverton' : rng.pick(PLACE_WORDS),
      openHours: {
        mon: weekday,
        tue: weekday,
        wed: weekday,
        thu: rng.chance(0.3) ? '09:00-20:00' : weekday,
        fri: weekday,
        sat: rng.pick(['10:00-16:00', '09:00-13:00', '10:00-17:00']),
        sun: flagship || rng.chance(0.4) ? '12:00-16:00' : 'closed',
      },
      seats: flagship ? rng.int(300, 600) : rng.int(20, 250),
      opened: flagship ? rng.int(1890, 1930) : rng.int(1935, 2024),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Books (books, starter_books, workshop_books, catalog_large, dirty_books)
// ---------------------------------------------------------------------------------------------

const GENRE_WEIGHTS: (readonly [Genre, number])[] = [
  ['scifi', 12],
  ['fantasy', 12],
  ['mystery', 11],
  ['classic', 10],
  ['romance', 8],
  ['history', 7],
  ['biography', 6],
  ['science', 7],
  ['children', 9],
  ['poetry', 3],
  ['reference', 4],
  ['horror', 5],
  ['thriller', 6],
];

function fictionalAuthors(rng: Rng): string[] {
  const count = rng.weighted([
    [1, 84],
    [2, 11],
    [3, 4],
    [4, 1],
  ] as const);
  const names = new Set<string>();
  while (names.size < count) names.add(`${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`);
  return [...names];
}

function fictionalBook(rng: Rng, genre: Genre): { title: string; authors: string[] } {
  const authors = fictionalAuthors(rng);
  if (genre === 'reference') {
    return { title: `${rng.pick(REFERENCE_PREFIXES)} ${rng.pick(REFERENCE_TOPICS)}`, authors };
  }
  const noun = rng.pick(GENRE_NOUNS[genre]);
  const title = rng.weighted([
    [`The ${rng.pick(TITLE_ADJECTIVES)} ${noun}`, 40],
    [`${noun} of ${rng.pick(PLACE_WORDS)}`, 20],
    [`The ${noun} of ${rng.pick(PLACE_WORDS)}`, 15],
    [`${rng.pick(FIRST_NAMES)}'s ${noun}`, 10],
    [`A ${rng.pick(TITLE_ADJECTIVES)} ${noun}`, 15],
  ] as const);
  return { title, authors };
}

function pagesFor(rng: Rng, genre: Genre): number {
  switch (genre) {
    case 'children':
      return rng.int(24, 260);
    case 'poetry':
      return rng.int(48, 220);
    case 'reference':
      return rng.int(180, 1400);
    case 'fantasy':
    case 'history':
      return rng.int(180, 900);
    default:
      return rng.int(110, 620);
  }
}

function ratings(rng: Rng): Document[] {
  const count = rng.weighted([
    [0, 15],
    [1, 15],
    [2, 15],
    [3, 15],
    [4, 15],
    [5, 10],
    [6, 8],
    [7, 7],
  ] as const);
  return Array.from({ length: count }, () => {
    const score = rng.weighted([
      [1, 5],
      [2, 10],
      [3, 25],
      [4, 35],
      [5, 25],
    ] as const);
    return {
      memberNo: memberNo(rng.int(1, COUNTS.members)),
      score: new Int32(score),
      ...(rng.chance(0.4) ? { text: rng.pick(REVIEW_SNIPPETS) } : {}),
    };
  });
}

interface BookOptions {
  real?: RealBook;
  isbn?: string;
  branch?: string;
  status?: string;
}

function makeBook(
  rng: Rng,
  ids: IdFactory,
  branches: string[],
  options: BookOptions = {},
): Document {
  const real = options.real;
  const genre: Genre = real?.genre ?? rng.weighted(GENRE_WEIGHTS);
  const { title, authors } = real ?? fictionalBook(rng, genre);
  const year = real?.year ?? rng.int(genre === 'classic' ? 1800 : 1950, 2025);
  const pages = real?.pages ?? pagesFor(rng, genre);
  const addedAt = rng.date(new Date('2012-01-01T00:00:00Z'), daysBefore(1));
  const status =
    options.status ??
    rng.weighted([
      ['available', 70],
      ['checked_out', 18],
      ['lost', 4],
      ['withdrawn', 4],
      ['damaged', 4],
    ] as const);
  const copies = rng.int(1, 6);
  const available =
    status === 'available'
      ? rng.int(1, copies)
      : status === 'checked_out'
        ? rng.int(0, copies - 1)
        : 0;
  const formatType = rng.weighted([
    ['paperback', 45],
    ['hardcover', 30],
    ['ebook', 15],
    ['audiobook', 10],
  ] as const);
  const isbn = options.isbn ?? real?.isbn ?? newIsbn(rng);
  if (options.isbn || real?.isbn) usedIsbns.add(isbn);

  return {
    _id: ids.at(addedAt),
    isbn,
    title,
    authors: [...authors],
    genre,
    tags: rng.sample(TAGS_BY_GENRE[genre], rng.int(0, 4)),
    year,
    pages,
    language: rng.weighted(LANGUAGES),
    ...(rng.chance(0.92) ? { publisher: rng.pick(PUBLISHERS) } : {}),
    format: {
      type: formatType,
      ...(formatType === 'audiobook' ? { minutes: Math.round(pages * rng.float(1.4, 1.9)) } : {}),
    },
    branch: options.branch ?? pickBranch(rng, branches),
    copies,
    available,
    holdsCount:
      available === 0
        ? rng.int(0, 8)
        : rng.weighted([
            [0, 70],
            [1, 15],
            [2, 10],
            [3, 5],
          ] as const),
    status,
    loanPeriodDays:
      genre === 'reference'
        ? rng.pick([14, 21])
        : rng.weighted([
            [14, 30],
            [21, 55],
            [28, 15],
          ] as const),
    replacementCost: money(rng.float(8, 45)),
    ...(rng.chance(0.1)
      ? { legacyShelfCode: `${genre.slice(0, 3).toUpperCase()}-${rng.int(100, 999)}` }
      : {}),
    ...(rng.chance(0.15) ? { isbn10: isbn10From(isbn) } : {}),
    ...(status === 'damaged' && rng.chance(0.5) ? { repairFee: money(rng.float(10, 40)) } : {}),
    ratings: ratings(rng),
    addedAt,
  };
}

function generateBookSet(rng: Rng, ids: IdFactory, branches: string[], count: number): Document[] {
  const docs = REAL_BOOKS.map((real) => makeBook(rng, ids, branches, { real }));
  while (docs.length < count) docs.push(makeBook(rng, ids, branches));
  return rng.sample(docs, docs.length);
}

/** Forces the data situations specific challenges depend on (BUILD_PLAN.md §10.2 "Teaching traps"). */
function plantBookTraps(rng: Rng, books: Document[]): void {
  const fictional = books.filter((b) => !REAL_BOOKS.some((r) => r.title === b.title));

  // L2-01: books with exactly 200 pages make $lt and $lte differ.
  for (const book of fictional.slice(0, 8)) book.pages = 200;

  // L5-09: exactly one rating with an impossible score of 6.
  const withRatings = fictional.filter((b) => (b.ratings as Document[]).length >= 3);
  (withRatings[0].ratings as Document[])[1].score = new Int32(6);

  // L6-10: a book whose two lowest ratings tie.
  withRatings[1].ratings = [
    { memberNo: memberNo(17), score: new Int32(2), text: 'Not for me, but I see the appeal.' },
    { memberNo: memberNo(240), score: new Int32(4) },
    { memberNo: memberNo(512), score: new Int32(2) },
    { memberNo: memberNo(733), score: new Int32(5), text: 'Beautifully written.' },
  ];

  // L4-10: damaged Hilltop books both with and without a repairFee.
  const [withFee, withoutFee] = fictional.slice(20, 22);
  for (const book of [withFee, withoutFee]) {
    Object.assign(book, { branch: 'Hilltop', status: 'damaged', available: 0 });
  }
  withFee.repairFee = money(rng.float(10, 40));
  delete withoutFee.repairFee;
}

/** dirty_books: the same shape as books, with deliberate inconsistencies for L3-06/L3-07. */
function dirtyBooks(rng: Rng, ids: IdFactory, branches: string[]): Document[] {
  const docs = generateBookSet(rng, ids, branches, COUNTS.dirty_books);
  const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  docs.forEach((doc, i) => {
    // The first rows guarantee every kind of inconsistency exists at least once.
    const forced = i < 11 ? i : -1;
    if (forced === 0 || rng.chance(0.12)) doc.year = String(doc.year);
    else if (forced === 1 || rng.chance(0.06)) doc.year = new Double(Number(doc.year));
    if (forced === 2 || rng.chance(0.08)) doc.pages = String(doc.pages);
    if (forced === 3 || rng.chance(0.06)) doc.publisher = null;
    if (forced === 4) delete doc.publisher;
    if (forced === 5 || rng.chance(0.08)) {
      doc.genre = rng.pick([
        capitalise(String(doc.genre)),
        String(doc.genre).toUpperCase(),
        ` ${doc.genre}`,
      ]);
    }
    if (forced === 6 || rng.chance(0.06)) doc.tags = (doc.tags as string[]).join(',');
    if (forced === 7 || rng.chance(0.05)) delete doc.status;
    if (forced === 8 || rng.chance(0.04)) doc.available = Number(doc.copies) + rng.int(1, 3);
    if (forced === 9 || rng.chance(0.04)) delete doc.isbn;
    // Legacy rows: a single `author` string where clean rows have an `authors` array.
    if (forced === 10 || rng.chance(0.05)) {
      const { authors, ...rest } = doc;
      const legacy: Document = {};
      for (const [key, value] of Object.entries(rest)) {
        legacy[key] = value;
        if (key === 'title') legacy.author = (authors as string[]).join(' & ');
      }
      for (const key of Object.keys(doc)) delete doc[key];
      Object.assign(doc, legacy);
    }
    if (rng.chance(0.05)) doc.title = `${doc.title} `;
  });
  return docs;
}

// ---------------------------------------------------------------------------------------------
// Members, loans, holds, counters
// ---------------------------------------------------------------------------------------------

function generateMembers(rng: Rng, ids: IdFactory): Document[] {
  return Array.from({ length: COUNTS.members }, (_, index) => {
    const n = index + 1;
    const first = rng.pick(FIRST_NAMES);
    const last = rng.pick(LAST_NAMES);
    const city = rng.weighted(MEMBER_CITIES);
    const joined = rng.date(new Date('2008-01-01T00:00:00Z'), daysBefore(2));
    const phone = rng.weighted([
      ['number', 60],
      ['null', 20],
      ['missing', 20],
    ] as const);
    return {
      _id: ids.at(joined),
      memberNo: memberNo(n),
      name: `${first} ${last}`,
      email: `${first}.${last}.${n}@example.com`.toLowerCase(),
      address: {
        street: `${rng.int(1, 240)} ${rng.pick(STREET_NAMES)}`,
        city,
        postcode: `${city.slice(0, 2).toUpperCase()}${rng.int(1, 9)} ${rng.int(1, 9)}${rng.pick(['AB', 'CD', 'EF', 'GH', 'JK'])}`,
      },
      joined,
      membership: rng.weighted([
        ['standard', 60],
        ['student', 25],
        ['premium', 15],
      ] as const),
      finesDue: rng.chance(0.65) ? new Double(0) : money(rng.float(0.5, 60)),
      ...(phone === 'number' ? { phone: `(555) 01${rng.int(10, 99)}-${rng.int(1000, 9999)}` } : {}),
      ...(phone === 'null' ? { phone: null } : {}),
      borrowedCount: 0, // filled in from loans below
      preferences: {
        newsletter: rng.chance(0.55),
        genres: rng.sample(GENRES, rng.int(0, 3)),
      },
    };
  });
}

function generateLoans(
  rng: Rng,
  ids: IdFactory,
  members: Document[],
  books: Document[],
  branches: string[],
) {
  const loans: Document[] = [];
  for (let i = 0; i < COUNTS.loans; i++) {
    const loanId = 1001 + i;
    const member = rng.pick(members);
    const checkedOutAt = rng.date(daysBefore(400), daysBefore(1));
    let itemCount: number = rng.weighted([
      [1, 35],
      [2, 30],
      [3, 20],
      [4, 10],
      [5, 5],
    ] as const);
    if (loanId === 1042) itemCount = Math.max(itemCount, 3); // L5-10 renews every item in loan 1042

    const items = rng.sample(books, itemCount).map((book) => {
      const renewals = rng.weighted([
        [0, 50],
        [1, 25],
        [2, 12],
        [3, 8],
        [4, 5],
      ] as const);
      const dueDate = addDays(checkedOutAt, Number(book.loanPeriodDays) * (1 + renewals));
      // Items renewed 3+ times are never returned, so L5-13's two arrayFilters never hit the same element.
      const returned = renewals < 3 && rng.chance(dueDate < ANCHOR_DATE ? 0.75 : 0.2);
      let returnedAt: Date | undefined;
      let lateDays = 0;
      if (returned) {
        const latest = Math.min(addDays(dueDate, 10).getTime(), ANCHOR_DATE.getTime());
        returnedAt = rng.date(addDays(checkedOutAt, 1), new Date(latest));
        lateDays = Math.max(0, Math.floor((returnedAt.getTime() - dueDate.getTime()) / DAY_MS));
      } else if (dueDate < ANCHOR_DATE) {
        lateDays = Math.floor((ANCHOR_DATE.getTime() - dueDate.getTime()) / DAY_MS);
      }
      return {
        isbn: book.isbn,
        title: book.title,
        dueDate,
        ...(returnedAt ? { returnedAt } : {}),
        renewals,
        lateFee: money(Math.min(lateDays * 0.25, 30)),
      };
    });

    const open = items.filter((item) => !('returnedAt' in item));
    const status =
      open.length === 0
        ? 'returned'
        : open.some((item) => item.dueDate < ANCHOR_DATE)
          ? 'overdue'
          : 'active';
    const feeSum = items.reduce((sum, item) => sum + item.lateFee.valueOf(), 0);
    // ~15% have a stale total so L6-07's recalculation visibly changes something.
    const totalFees = rng.chance(0.15) ? money(feeSum + rng.float(0.5, 5)) : money(feeSum);
    member.borrowedCount = Number(member.borrowedCount) + open.length;

    loans.push({
      _id: ids.at(checkedOutAt),
      loanId,
      memberId: member._id,
      memberNo: member.memberNo,
      branch: pickBranch(rng, branches),
      status,
      checkedOutAt,
      items,
      totalFees,
    });
  }
  return loans;
}

function generateHolds(
  rng: Rng,
  ids: IdFactory,
  members: Document[],
  books: Document[],
): Document[] {
  const wanted = books.filter((b) => Number(b.holdsCount) > 0);
  const weights = wanted.map((b) => [b, Number(b.holdsCount)] as const);
  return Array.from({ length: COUNTS.holds }, () => {
    const book = rng.weighted(weights);
    const requestedAt = rng.date(daysBefore(120), daysBefore(0));
    return {
      _id: ids.at(requestedAt),
      isbn: book.isbn,
      memberNo: rng.pick(members).memberNo,
      branch: book.branch,
      requestedAt,
    };
  }).sort((a, b) => a.requestedAt.getTime() - b.requestedAt.getTime());
}

function generateCounters(rng: Rng, branches: string[]): Document[] {
  return [
    { _id: 'libraryCard', seq: COUNTS.members },
    ...branches.map((name) => ({ _id: `card:${name}`, seq: rng.int(0, 5000) })),
  ];
}

// ---------------------------------------------------------------------------------------------
// Checks: fail generation if a collection is too small or a teaching trap is missing
// ---------------------------------------------------------------------------------------------

function checkDataset(data: Record<string, Document[]>): void {
  const problems: string[] = [];
  const expect = (ok: boolean, message: string) => ok || problems.push(message);
  const books = data.books;

  for (const [name, docs] of Object.entries(data)) {
    if (name !== 'meta')
      expect(docs.length >= 1000, `${name} has ${docs.length} documents (need ≥ 1000)`);
  }
  expect(
    books.some((b) => b.title === 'Dune'),
    'books: Dune missing',
  );
  const authorsOf = (b: Document) => (b.authors as string[] | undefined) ?? [];
  expect(
    books.filter((b) => authorsOf(b).includes('Ursula K. Le Guin')).length >= 3,
    'books: fewer than 3 Le Guin books',
  );
  expect(
    books.filter((b) => authorsOf(b).length >= 2).length >= 50,
    'books: fewer than 50 co-written books',
  );
  expect(
    books.some((b) => authorsOf(b).length >= 3),
    'books: no book with 3+ authors',
  );
  expect(
    books.some((b) => b.title === 'Good Omens'),
    'books: Good Omens (two authors) missing',
  );
  expect(
    books.filter((b) => b.pages === 200).length >= 5,
    'books: fewer than 5 books with exactly 200 pages',
  );
  expect(
    books.flatMap((b) => b.ratings as Document[]).filter((r) => Number(r.score) === 6).length === 1,
    'books: there must be exactly one rating with score 6',
  );
  expect(
    books.some((b) => b.branch === 'Hilltop' && b.status === 'damaged' && 'repairFee' in b) &&
      books.some((b) => b.branch === 'Hilltop' && b.status === 'damaged' && !('repairFee' in b)),
    'books: need damaged Hilltop books with and without repairFee',
  );
  expect(
    books.some((b) => b.branch === 'Central' && b.loanPeriodDays === 21) &&
      books.some((b) => b.branch === 'Central' && b.loanPeriodDays !== 21),
    'books: Central needs books with and without loanPeriodDays 21',
  );
  expect(
    books.some((b) => Number(b.holdsCount) > Number(b.available)),
    'books: none with more holds than copies',
  );
  expect(
    books.some((b) => !('publisher' in b)),
    'books: none missing publisher',
  );
  expect(
    books.some((b) => b.genre === 'reference'),
    'books: no reference books',
  );
  for (const status of ['lost', 'withdrawn', 'damaged', 'checked_out']) {
    expect(
      books.some((b) => b.status === status),
      `books: no ${status} books`,
    );
  }
  expect(
    data.starter_books.some((b) => b.title === 'Dune'),
    'starter_books: Dune missing',
  );
  const target = data.workshop_books.find((b) => b.isbn === WORKSHOP_TARGET_ISBN);
  expect(
    !!target && Number(target.available) >= 1,
    `workshop_books: ${WORKSHOP_TARGET_ISBN} missing or unavailable`,
  );
  expect(
    data.workshop_books.some((b) => b.status === 'withdrawn'),
    'workshop_books: no withdrawn books',
  );
  expect(
    data.members.some((m) => (m.address as Document).city === 'Riverton'),
    'members: nobody in Riverton',
  );
  expect(
    data.members.some((m) => m.phone === null) && data.members.some((m) => !('phone' in m)),
    'members: need both null and missing phone',
  );
  const items = data.loans.flatMap((l) => l.items as Document[]);
  expect(
    !items.some((item) => Number(item.renewals) >= 3 && 'returnedAt' in item),
    'loans: an item with 3+ renewals was returned',
  );
  expect(
    items.some((item) => Number(item.renewals) >= 3),
    'loans: no items with 3+ renewals',
  );
  const loan1042 = data.loans.find((l) => l.loanId === 1042);
  expect(
    ((loan1042?.items as Document[] | undefined) ?? []).length >= 3,
    'loans: loan 1042 needs at least 3 items',
  );
  const dirty = data.dirty_books;
  expect(
    dirty.some((b) => typeof b.year === 'string'),
    'dirty_books: no string years',
  );
  expect(
    dirty.some((b) => b.year instanceof Double),
    'dirty_books: no double years',
  );
  expect(
    dirty.some((b) => b.publisher === null),
    'dirty_books: no null publisher',
  );
  expect(
    dirty.some((b) => typeof b.author === 'string' && !('authors' in b)),
    'dirty_books: no legacy author rows',
  );

  if (problems.length > 0)
    throw new Error(`Dataset checks failed:\n  - ${problems.join('\n  - ')}`);
}

// ---------------------------------------------------------------------------------------------

async function main(): Promise<void> {
  // One RNG per collection, so changing one collection never reshuffles the others.
  const rngFor = (offset: number) => new Rng(RANDOM_SEED + offset);
  const ids = new IdFactory(rngFor(1));
  const branches = branchNames(rngFor(2));

  const books = generateBookSet(rngFor(10), ids, branches, COUNTS.books);
  plantBookTraps(rngFor(11), books);
  const starterBooks = generateBookSet(rngFor(20), ids, branches, COUNTS.starter_books);
  const workshopBooks = generateBookSet(rngFor(30), ids, branches, COUNTS.workshop_books - 1);
  workshopBooks.push(
    makeBook(rngFor(31), ids, branches, {
      real: REAL_BOOKS.find((b) => b.title === 'Of Mice and Men'),
      isbn: WORKSHOP_TARGET_ISBN,
      branch: 'Central',
      status: 'available',
    }),
  );
  const catalogLarge = generateBookSet(rngFor(40), ids, branches, COUNTS.catalog_large);
  const dirty = dirtyBooks(rngFor(50), ids, branches);
  const members = generateMembers(rngFor(60), ids);
  const loans = generateLoans(rngFor(70), ids, members, books, branches);
  const holds = generateHolds(rngFor(80), ids, members, books);

  const data: Record<string, Document[]> = {
    books,
    members,
    loans,
    holds,
    branches: generateBranches(rngFor(90), branches),
    counters: generateCounters(rngFor(100), branches),
    starter_books: starterBooks,
    workshop_books: workshopBooks,
    dirty_books: dirty,
    catalog_large: catalogLarge,
  };
  data.meta = [
    {
      _id: 'dataset',
      datasetVersion: DATASET_VERSION,
      generatedFor: ANCHOR_DATE,
      seed: RANDOM_SEED,
      counts: Object.fromEntries(Object.entries(data).map(([name, docs]) => [name, docs.length])),
    },
  ];

  checkDataset(data);

  await mkdir(DATASET_DIR, { recursive: true });
  for (const file of await readdir(DATASET_DIR)) {
    if (/\.(json|jsonl|ndjson)$/.test(file)) await rm(join(DATASET_DIR, file));
  }

  const manifest: Manifest = {
    datasetVersion: DATASET_VERSION,
    seed: RANDOM_SEED,
    collections: {},
  };
  for (const [name, docs] of Object.entries(data)) {
    const file = `${name}.json`;
    manifest.collections[name] = {
      file,
      ...(await writeCollectionFile(join(DATASET_DIR, file), docs)),
    };
    console.log(
      `  ${name.padEnd(16)} ${String(docs.length).padStart(5)} documents → dataset/${file}`,
    );
  }
  await writeFile(join(DATASET_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Dataset ${DATASET_VERSION} written to ${DATASET_DIR}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
