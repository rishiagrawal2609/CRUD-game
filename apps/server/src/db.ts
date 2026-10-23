import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MongoClient, type Db, type Document } from 'mongodb';
import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server-core';
import {
  DATASET_DIR,
  DATASET_VERSION,
  INDEXES,
  READER_USER,
  readCollectionFile,
  type Manifest,
} from '@crud-quest/library';
import type { AppConfig } from './config.js';

const MONGO_VERSION = '8.2.0';
const MAX_SEED_BATCH = 1000;

export interface RuntimeDatabases {
  libraryClient: MongoClient;
  libraryDb: Db;
  libraryCache: Map<string, Document[]>;
  collectionMap: Record<string, string>;
  scratchClient: MongoClient;
  datasetVersion: string;
  close(): Promise<void>;
}

export async function connectDatabases(config: AppConfig): Promise<RuntimeDatabases> {
  const manifest = await readManifest();
  let memoryLibrary: MongoMemoryServer | undefined;
  let memoryScratch: MongoMemoryReplSet | undefined;
  let libraryClient: MongoClient | undefined;
  let scratchClient: MongoClient | undefined;

  try {
    let libraryUri = config.libraryUri;
    if (!libraryUri) {
      const adminPassword = randomBytes(32).toString('base64url');
      const readerPassword = randomBytes(32).toString('base64url');
      memoryLibrary = await MongoMemoryServer.create({
        binary: { version: MONGO_VERSION },
        auth: { enable: true, customRootName: 'crud_admin', customRootPwd: adminPassword },
      });
      await seedMemoryLibrary(
        memoryLibrary.getUri('admin'),
        config.libraryDbName,
        adminPassword,
        readerPassword,
        manifest,
      );
      libraryUri = withCredentials(
        memoryLibrary.getUri(config.libraryDbName),
        READER_USER,
        readerPassword,
        config.libraryDbName,
      );
    }

    libraryClient = new MongoClient(libraryUri, {
      appName: 'crud-quest-library-reader',
      maxPoolSize: 50,
      serverSelectionTimeoutMS: 5000,
    });
    await libraryClient.connect();
    const libraryDb = libraryClient.db(config.libraryDbName);
    const { cache, datasetVersion } = await loadLibraryCache(libraryDb, manifest);

    let scratchUri = config.scratchUri;
    if (!scratchUri) {
      memoryScratch = await MongoMemoryReplSet.create({
        binary: { version: MONGO_VERSION },
        replSet: { count: 1, storageEngine: 'wiredTiger' },
      });
      scratchUri = memoryScratch.getUri();
    }
    scratchClient = new MongoClient(scratchUri, {
      appName: 'crud-quest-scratch',
      maxPoolSize: 50,
      serverSelectionTimeoutMS: 5000,
    });
    await scratchClient.connect();

    const readyLibraryClient = libraryClient;
    const readyScratchClient = scratchClient;
    return {
      libraryClient: readyLibraryClient,
      libraryDb,
      libraryCache: cache,
      collectionMap: Object.fromEntries([...cache.keys()].map((name) => [name, name])),
      scratchClient: readyScratchClient,
      datasetVersion,
      async close() {
        await Promise.allSettled([readyLibraryClient.close(), readyScratchClient.close()]);
        await Promise.allSettled([memoryLibrary?.stop(), memoryScratch?.stop()]);
      },
    };
  } catch (error) {
    await Promise.allSettled([libraryClient?.close(), scratchClient?.close()]);
    await Promise.allSettled([memoryLibrary?.stop(), memoryScratch?.stop()]);
    throw error;
  }
}

async function readManifest(): Promise<Manifest> {
  return JSON.parse(await readFile(join(DATASET_DIR, 'manifest.json'), 'utf8')) as Manifest;
}

async function seedMemoryLibrary(
  adminUri: string,
  databaseName: string,
  adminPassword: string,
  readerPassword: string,
  manifest: Manifest,
): Promise<void> {
  const client = new MongoClient(withCredentials(adminUri, 'crud_admin', adminPassword, 'admin'), {
    appName: 'crud-quest-local-library-seed',
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 5000,
  });
  await client.connect();
  try {
    const db = client.db(databaseName);
    for (const [name, entry] of Object.entries(manifest.collections)) {
      const documents = await readCollectionFile(join(DATASET_DIR, entry.file));
      if (documents.length !== entry.count)
        throw new Error('Dataset count mismatch for ' + name + '.');
      const collection = db.collection(name);
      for (let offset = 0; offset < documents.length; offset += MAX_SEED_BATCH) {
        await collection.insertMany(documents.slice(offset, offset + MAX_SEED_BATCH), {
          ordered: true,
        });
      }
      const specs = INDEXES[name];
      if (specs?.length) {
        await collection.createIndexes(specs.map(({ key, options }) => ({ key, ...options })));
      }
    }
    await client.db('admin').command({
      createUser: READER_USER,
      pwd: readerPassword,
      roles: [{ role: 'read', db: databaseName }],
    });
  } finally {
    await client.close();
  }
}

async function loadLibraryCache(
  db: Db,
  manifest: Manifest,
): Promise<{ cache: Map<string, Document[]>; datasetVersion: string }> {
  if (manifest.datasetVersion !== DATASET_VERSION) {
    throw new Error('The dataset files do not match the server build version.');
  }
  const marker = await db
    .collection('meta')
    .findOne({ _id: 'dataset' } as Document, { maxTimeMS: 5000 });
  if (marker?.datasetVersion !== DATASET_VERSION) {
    throw new Error('The Library DB datasetVersion does not match the server build.');
  }

  const cache = new Map<string, Document[]>();
  for (const [name, entry] of Object.entries(manifest.collections)) {
    if (name === 'meta') continue;
    const documents = await db.collection(name).find({}, { maxTimeMS: 30_000 }).toArray();
    if (documents.length !== entry.count) {
      throw new Error('The Library DB document count does not match the dataset for ' + name + '.');
    }
    cache.set(name, documents);
  }
  return { cache, datasetVersion: String(marker.datasetVersion) };
}

function withCredentials(
  uri: string,
  username: string,
  password: string,
  authSource: string,
): string {
  const value = new URL(uri);
  value.username = username;
  value.password = password;
  value.searchParams.set('authSource', authSource);
  value.searchParams.set('directConnection', 'true');
  return value.toString();
}
