import { fileURLToPath } from 'node:url';

/** Version of the generated dataset. A new version is ingested into a new database (BUILD_PLAN.md §10.4). */
export const DATASET_VERSION = '2026.1';
export const DEFAULT_DB_NAME = `library_${DATASET_VERSION.replace('.', '_')}`;
export const READER_USER = 'library_reader';

/** "Today" inside the dataset. Every generated date is relative to this, so output never depends on the clock. */
export const ANCHOR_DATE = new Date('2026-06-30T00:00:00Z');

/** Fixed seed: the same seed always produces byte-identical JSON files. */
export const RANDOM_SEED = 20261;

/** Every collection holds at least 1,000 documents, except `meta`, which is a single marker document. */
export const COUNTS = {
  books: 1200,
  members: 1000,
  loans: 1500,
  holds: 1000,
  branches: 1000,
  starter_books: 1000,
  workshop_books: 1000,
  dirty_books: 1000,
  catalog_large: 5000,
} as const;

export const FLAGSHIP_BRANCHES = ['Central', 'Riverside', 'Hilltop'] as const;

/** The book W-05 asks players to update (BUILD_PLAN.md §4A.2). */
export const WORKSHOP_TARGET_ISBN = '978-0-14-118776-1';

export const DATASET_DIR = fileURLToPath(new URL('../dataset/', import.meta.url));
export const ROOT_ENV_FILE = fileURLToPath(new URL('../../../.env', import.meta.url));
