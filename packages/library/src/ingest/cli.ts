/**
 * Ingests JSON files into the Library DB.
 *
 *   pnpm library:ingest                      # packages/library/dataset → $LIBRARY_DB_NAME
 *   pnpm library:ingest -- --dry-run         # parse, validate and check only
 *   pnpm library:ingest -- --dir ./my-json --db library_custom
 *   pnpm library:ingest -- --force           # replace an existing database
 *
 * Each `<collection>.json` (array) or `<collection>.jsonl` file becomes one collection.
 * Env: LIBRARY_ADMIN_URI (write access), LIBRARY_READER_PASSWORD, LIBRARY_DB_NAME.
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DATASET_DIR, DEFAULT_DB_NAME } from '../config.js';
import { loadRootEnv } from '../env.js';
import { runIngestion, type Logger } from './pipeline.js';

loadRootEnv();

const { values } = parseArgs({
  options: {
    dir: { type: 'string' },
    db: { type: 'string' },
    force: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
    'batch-size': { type: 'string', default: '1000' },
    help: { type: 'boolean', default: false },
  },
});

if (values.help) {
  console.log(
    'Usage: library:ingest [--dir <path>] [--db <name>] [--dry-run] [--force] [--batch-size <n>]',
  );
  process.exit(0);
}

const started = Date.now();
const log: Logger = {
  stage: (name) => console.log(`\n▸ ${name}`),
  info: (message) => console.log(`  ${message}`),
  warn: (message) => console.log(`  ⚠ ${message}`),
};

runIngestion(
  {
    dir: values.dir ? resolve(process.env.INIT_CWD ?? process.cwd(), values.dir) : DATASET_DIR,
    dbName: values.db ?? process.env.LIBRARY_DB_NAME ?? DEFAULT_DB_NAME,
    adminUri: process.env.LIBRARY_ADMIN_URI,
    readerPassword: process.env.LIBRARY_READER_PASSWORD,
    force: values.force,
    dryRun: values['dry-run'],
    batchSize: Math.max(1, Number(values['batch-size'])),
  },
  log,
)
  .then((result) => {
    const total = Object.values(result.counts).reduce((a, b) => a + b, 0);
    console.log(
      `\n✔ ${result.status}: ${total} documents in ${Object.keys(result.counts).length} collections (${((Date.now() - started) / 1000).toFixed(1)} s)`,
    );
  })
  .catch((error: unknown) => {
    console.error(`\n✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
