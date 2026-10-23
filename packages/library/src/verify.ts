/**
 * Proves the Library DB matches the dataset files and is read-only for the app's user.
 * Connects with LIBRARY_URI (the read-only `library_reader` user), as the game server will.
 *
 *   pnpm library:verify
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MongoClient, MongoServerError } from 'mongodb';
import { DATASET_DIR, DEFAULT_DB_NAME } from './config.js';
import { fingerprint, serializeDocument, type Manifest } from './ejson-files.js';
import { loadRootEnv, requireEnv } from './env.js';
import { INDEXES } from './ingest/pipeline.js';

const UNAUTHORIZED = 13;

async function main(): Promise<boolean> {
  loadRootEnv();
  const uri = requireEnv('LIBRARY_URI');
  const dbName = process.env.LIBRARY_DB_NAME ?? DEFAULT_DB_NAME;
  const manifest = JSON.parse(
    await readFile(join(DATASET_DIR, 'manifest.json'), 'utf8'),
  ) as Manifest;

  const client = new MongoClient(uri, { appName: 'crud-quest-library-verify' });
  await client.connect();
  let ok = true;
  const fail = (message: string) => {
    ok = false;
    console.log(`  ✖ ${message}`);
  };

  try {
    const db = client.db(dbName);
    console.log(`Verifying ${dbName} against dataset ${manifest.datasetVersion}\n`);
    console.log(`  ${'collection'.padEnd(16)} ${'count'.padStart(6)}  content`);

    for (const [name, entry] of Object.entries(manifest.collections)) {
      // promoteValues: false keeps Int32/Double wrappers, so the fingerprint matches the files exactly.
      const docs = await db.collection(name).find({}, { promoteValues: false }).toArray();
      const sameContent = fingerprint(docs.map(serializeDocument)) === entry.sha256;
      const line = `  ${name.padEnd(16)} ${String(docs.length).padStart(6)}  ${sameContent ? 'matches' : 'DIFFERS'}`;
      if (docs.length !== entry.count || !sameContent) fail(line.trim());
      else console.log(line);
    }

    for (const [name, specs] of Object.entries(INDEXES)) {
      const existing = await db.collection(name).listIndexes().toArray();
      for (const spec of specs) {
        const wanted = JSON.stringify(spec.key);
        if (!existing.some((index) => JSON.stringify(index.key) === wanted))
          fail(`${name}: index ${wanted} missing`);
      }
    }

    try {
      await db.collection('meta').insertOne({ _id: 'write-probe' } as never);
      await db.collection('meta').deleteOne({ _id: 'write-probe' } as never);
      fail('the LIBRARY_URI user can WRITE to the library; it must only have the read role');
    } catch (error) {
      if (error instanceof MongoServerError && error.code === UNAUTHORIZED) {
        console.log('\n  ✔ write attempt rejected: the app user is read-only');
      } else {
        throw error;
      }
    }
  } finally {
    await client.close();
  }
  console.log(ok ? '\n✔ Library DB verified' : '\n✖ Library DB verification failed');
  return ok;
}

main()
  .then((ok) => process.exit(ok ? 0 : 1))
  .catch((error: unknown) => {
    console.error(`✖ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
