/**
 * JSON → Library DB ingestion pipeline.
 *
 *   discover → parse → validate → relations → integrity → [dry run stops] →
 *   prepare → load → index → reader user → commit → post-check
 *
 * The `meta` document is written last and acts as the commit marker: a database without it
 * is an interrupted run and is dropped and reloaded on the next attempt.
 */
import { readdir, readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { MongoClient, type CreateIndexesOptions, type Document } from 'mongodb';
import { DATASET_VERSION, READER_USER } from '../config.js';
import {
  fingerprint,
  readCollectionFile,
  serializeDocument,
  type Manifest,
} from '../ejson-files.js';
import { SCHEMAS } from './schemas.js';

export interface IndexSpec {
  key: Document;
  options?: CreateIndexesOptions;
}

/** Fixed indexes for shared read performance (BUILD_PLAN.md §10.3). catalog_large deliberately has none. */
export const INDEXES: Record<string, IndexSpec[]> = {
  books: [
    { key: { isbn: 1 }, options: { unique: true } },
    { key: { genre: 1, year: -1 } },
    { key: { authors: 1 } },
  ],
  starter_books: [{ key: { isbn: 1 }, options: { unique: true } }],
  workshop_books: [{ key: { isbn: 1 }, options: { unique: true } }],
  members: [{ key: { memberNo: 1 }, options: { unique: true } }],
  loans: [
    { key: { loanId: 1 }, options: { unique: true } },
    { key: { memberId: 1 } },
    { key: { 'items.isbn': 1 } },
  ],
  holds: [{ key: { isbn: 1, requestedAt: 1 } }],
};

export interface IngestOptions {
  dir: string;
  dbName: string;
  adminUri?: string;
  readerPassword?: string;
  force: boolean;
  dryRun: boolean;
  batchSize: number;
}

export interface Logger {
  stage(name: string): void;
  info(message: string): void;
  warn(message: string): void;
}

export interface IngestResult {
  status: 'dry-run' | 'skipped' | 'ingested';
  counts: Record<string, number>;
}

const MAX_ISSUES_PER_COLLECTION = 5;

export async function runIngestion(options: IngestOptions, log: Logger): Promise<IngestResult> {
  // 1. Discover --------------------------------------------------------------------------------
  log.stage('discover');
  const files = (await readdir(options.dir))
    .filter((f) => /\.(json|jsonl|ndjson)$/i.test(f) && f !== 'manifest.json')
    .sort();
  if (files.length === 0) throw new Error(`No .json/.jsonl files found in ${options.dir}`);
  const manifest = await readManifest(options.dir);
  log.info(
    `${files.length} files in ${options.dir}${manifest ? ' (with manifest.json)' : ' (no manifest.json)'}`,
  );

  // 2. Parse -----------------------------------------------------------------------------------
  log.stage('parse');
  const data = new Map<string, Document[]>();
  for (const file of files) {
    const name = basename(file, extname(file));
    if (data.has(name)) throw new Error(`Two files map to collection "${name}"`);
    data.set(name, await readCollectionFile(join(options.dir, file)));
    log.info(`${name.padEnd(16)} ${String(data.get(name)?.length).padStart(5)} documents`);
  }

  // 3. Validate --------------------------------------------------------------------------------
  log.stage('validate');
  const issues: string[] = [];
  for (const [name, docs] of data) {
    const schema = SCHEMAS[name];
    if (!schema) {
      log.warn(`${name}: no schema registered; only checking that every entry is a document`);
    }
    let found = 0;
    const ids = new Set<string>();
    docs.forEach((doc, index) => {
      if (found >= MAX_ISSUES_PER_COLLECTION) return;
      const report = (message: string) => {
        issues.push(`${name}[${index}] ${message}`);
        found++;
      };
      if (typeof doc !== 'object' || doc === null || Array.isArray(doc))
        return report('is not a document');
      if (!('_id' in doc)) return report('has no _id');
      const id = serializeDocument({ id: doc._id });
      if (ids.has(id)) return report(`duplicate _id ${id}`);
      ids.add(id);
      if (!schema) return;
      const result = schema.safeParse(doc);
      if (!result.success) {
        const first = result.error.issues[0];
        report(`${first.path.join('.') || '(document)'}: ${first.message}`);
      }
    });
  }
  if (issues.length > 0) throw new Error(`Validation failed:\n  - ${issues.join('\n  - ')}`);
  log.info(`${data.size} collections valid`);

  // 4. Relations -------------------------------------------------------------------------------
  log.stage('relations');
  const relationIssues = checkRelations(data);
  if (relationIssues.length > 0)
    throw new Error(`Broken references:\n  - ${relationIssues.join('\n  - ')}`);
  log.info('all references resolve');

  // 5. Integrity -------------------------------------------------------------------------------
  log.stage('integrity');
  if (manifest) {
    for (const [name, entry] of Object.entries(manifest.collections)) {
      const docs = data.get(name);
      if (!docs) throw new Error(`manifest.json lists ${name}, but ${entry.file} is missing`);
      if (docs.length !== entry.count)
        throw new Error(`${name}: ${docs.length} documents, manifest says ${entry.count}`);
      if (fingerprint(docs.map(serializeDocument)) !== entry.sha256) {
        throw new Error(
          `${name}: content does not match manifest.json (was the file edited by hand?)`,
        );
      }
    }
    log.info(`counts and checksums match manifest ${manifest.datasetVersion}`);
  } else {
    log.warn('no manifest.json: skipping checksum verification');
  }
  if (!data.has('meta')) {
    data.set('meta', [
      {
        _id: 'dataset',
        datasetVersion: manifest?.datasetVersion ?? DATASET_VERSION,
        counts: Object.fromEntries([...data].map(([name, docs]) => [name, docs.length])),
      },
    ]);
    log.warn('no meta.json: a meta document was created from the input');
  }
  const counts = Object.fromEntries([...data].map(([name, docs]) => [name, docs.length]));
  if (options.dryRun) {
    log.info('dry run: nothing was written');
    return { status: 'dry-run', counts };
  }

  // 6. Prepare target --------------------------------------------------------------------------
  if (!options.adminUri) throw new Error('LIBRARY_ADMIN_URI is required to write the Library DB');
  const client = new MongoClient(options.adminUri, { appName: 'crud-quest-library-ingest' });
  await client.connect();
  try {
    const db = client.db(options.dbName);
    log.stage('prepare');
    const existing = await db.listCollections({}, { nameOnly: true }).toArray();
    const committed = await db.collection('meta').findOne({ _id: 'dataset' } as Document);
    const metaDoc = data.get('meta')?.[0];

    if (committed && !options.force) {
      const sameVersion = committed.datasetVersion === metaDoc?.datasetVersion;
      const sameCounts = await countsMatch(db, counts);
      if (!sameVersion || !sameCounts) {
        throw new Error(
          `${options.dbName} already holds a different dataset (${committed.datasetVersion}). ` +
            'Ingest a new version into a new database name, or pass --force to replace it.',
        );
      }
      log.info(
        `${options.dbName} already holds dataset ${committed.datasetVersion}; skipping load`,
      );
      await ensureReader(db, options, log);
      return { status: 'skipped', counts };
    }
    if (existing.length > 0) {
      log.warn(
        committed
          ? `--force: dropping ${options.dbName}`
          : `${options.dbName} has no commit marker (interrupted run): dropping it`,
      );
      await db.dropDatabase();
    }
    log.info(`target ${options.dbName} is empty`);

    // 7. Load ----------------------------------------------------------------------------------
    log.stage('load');
    for (const [name, docs] of data) {
      if (name === 'meta') continue;
      for (let start = 0; start < docs.length; start += options.batchSize) {
        await db
          .collection(name)
          .insertMany(docs.slice(start, start + options.batchSize), { ordered: true });
      }
      log.info(`${name.padEnd(16)} ${String(docs.length).padStart(5)} inserted`);
    }

    // 8. Indexes -------------------------------------------------------------------------------
    log.stage('index');
    for (const [name, specs] of Object.entries(INDEXES)) {
      if (!data.has(name)) continue;
      for (const spec of specs) {
        const indexName = await db.collection(name).createIndex(spec.key, spec.options ?? {});
        log.info(`${name}.${indexName}${spec.options?.unique ? ' (unique)' : ''}`);
      }
    }

    // 9. Read-only user ------------------------------------------------------------------------
    await ensureReader(db, options, log);

    // 10. Commit -------------------------------------------------------------------------------
    log.stage('commit');
    await db.collection('meta').insertMany(data.get('meta') ?? []);
    log.info(`meta written: ${options.dbName} is complete`);

    // 11. Post-check ---------------------------------------------------------------------------
    log.stage('post-check');
    if (!(await countsMatch(db, counts)))
      throw new Error('Document counts in the database differ from the input');
    log.info('document counts in the database match the input');
    return { status: 'ingested', counts };
  } finally {
    await client.close();
  }
}

async function readManifest(dir: string): Promise<Manifest | undefined> {
  try {
    return JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as Manifest;
  } catch {
    return undefined;
  }
}

async function countsMatch(
  db: ReturnType<MongoClient['db']>,
  counts: Record<string, number>,
): Promise<boolean> {
  for (const [name, expected] of Object.entries(counts)) {
    if ((await db.collection(name).countDocuments()) !== expected) return false;
  }
  return true;
}

async function ensureReader(
  db: ReturnType<MongoClient['db']>,
  options: IngestOptions,
  log: Logger,
): Promise<void> {
  log.stage('reader-user');
  if (!options.readerPassword) {
    log.warn(`LIBRARY_READER_PASSWORD not set: skipping the ${READER_USER} user`);
    return;
  }
  const roles = [{ role: 'read', db: options.dbName }];
  const info = await db.command({ usersInfo: READER_USER });
  const exists = (info.users as Document[]).length > 0;
  await db.command(
    exists
      ? { updateUser: READER_USER, pwd: options.readerPassword, roles }
      : { createUser: READER_USER, pwd: options.readerPassword, roles },
  );
  log.info(
    `${READER_USER} ${exists ? 'updated' : 'created'} with read-only access to ${options.dbName}`,
  );
}

/** Cross-collection references, checked only when both sides are part of the input. */
function checkRelations(data: Map<string, Document[]>): string[] {
  const problems: string[] = [];
  const keySet = (name: string, pick: (d: Document) => unknown) =>
    data.has(name) ? new Set((data.get(name) ?? []).map((d) => String(pick(d)))) : undefined;

  const memberIds = keySet('members', (m) => m._id);
  const memberNos = keySet('members', (m) => m.memberNo);
  const isbns = keySet('books', (b) => b.isbn);
  const branchIds = keySet('branches', (b) => b._id);

  const check = (ok: boolean, message: string) => {
    if (!ok && problems.length < 20) problems.push(message);
  };

  for (const loan of data.get('loans') ?? []) {
    if (memberIds)
      check(memberIds.has(String(loan.memberId)), `loans ${loan.loanId}: unknown memberId`);
    if (memberNos)
      check(memberNos.has(String(loan.memberNo)), `loans ${loan.loanId}: unknown memberNo`);
    if (branchIds)
      check(
        branchIds.has(String(loan.branch)),
        `loans ${loan.loanId}: unknown branch ${loan.branch}`,
      );
    for (const item of (loan.items as Document[]) ?? []) {
      if (isbns)
        check(isbns.has(String(item.isbn)), `loans ${loan.loanId}: unknown isbn ${item.isbn}`);
    }
  }
  for (const hold of data.get('holds') ?? []) {
    if (isbns) check(isbns.has(String(hold.isbn)), `holds: unknown isbn ${hold.isbn}`);
    if (memberNos)
      check(memberNos.has(String(hold.memberNo)), `holds: unknown memberNo ${hold.memberNo}`);
  }
  for (const name of ['books', 'starter_books', 'workshop_books', 'catalog_large']) {
    for (const book of data.get(name) ?? []) {
      if (branchIds)
        check(
          branchIds.has(String(book.branch)),
          `${name} ${book.isbn}: unknown branch ${book.branch}`,
        );
      for (const r of (book.ratings as Document[]) ?? []) {
        if (memberNos)
          check(
            memberNos.has(String(r.memberNo)),
            `${name} ${book.isbn}: rating by unknown ${r.memberNo}`,
          );
      }
    }
  }
  return problems;
}
