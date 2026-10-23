import { INDEXES } from '@crud-quest/library';
import type { RuntimeDatabases } from './db.js';
import type { PlayerSession } from './sessions.js';

const BATCH_SIZE = 1000;

export async function seedPlayground(
  databases: RuntimeDatabases,
  session: PlayerSession,
): Promise<void> {
  await seedDatabaseFromLibrary(databases, session.sandboxDatabaseName);
  session.sandboxSeeded = true;
  session.sandboxLastUsedAt = Date.now();
  session.playgroundMode = 'write';
}

export async function seedDatabaseFromLibrary(
  databases: RuntimeDatabases,
  databaseName: string,
  collectionNames?: readonly string[],
): Promise<void> {
  const scratchDb = databases.scratchClient.db(databaseName);
  await scratchDb.dropDatabase();
  try {
    const selectedCollections = collectionNames ?? [...databases.libraryCache.keys()];
    for (const name of new Set(selectedCollections)) {
      const documents = databases.libraryCache.get(name);
      if (!documents) throw new Error('No library data is available for ' + name + '.');
      const collection = scratchDb.collection(name);
      for (let offset = 0; offset < documents.length; offset += BATCH_SIZE) {
        await collection.insertMany(documents.slice(offset, offset + BATCH_SIZE), {
          ordered: true,
        });
      }
      const specs = INDEXES[name];
      if (specs?.length) {
        await collection.createIndexes(specs.map(({ key, options }) => ({ key, ...options })));
      }
    }
  } catch (error) {
    await scratchDb.dropDatabase().catch(() => undefined);
    throw error;
  }
}

export async function resetPlayground(
  databases: RuntimeDatabases,
  session: PlayerSession,
): Promise<void> {
  if (session.sandboxSeeded) {
    await databases.scratchClient.db(session.sandboxDatabaseName).dropDatabase();
  }
  session.sandboxSeeded = false;
  session.playgroundMode = 'read';
  delete session.activeChallengeId;
  session.tombstones.clear();
  delete session.lastChallengeRun;
  delete session.state.lastCursor;
}
