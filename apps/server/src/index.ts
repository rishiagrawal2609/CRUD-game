import { createServer } from 'node:http';
import { connectDatabases } from './db.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { SessionRegistry } from './sessions.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const databases = await connectDatabases(config);
  const sessions = new SessionRegistry();
  const app = createApp(config, databases, sessions);
  const server = createServer(app);
  const janitor = setInterval(() => {
    const now = Date.now();
    for (const session of sessions.values()) {
      const sessionExpired = now - session.lastSeenAt > config.sessionTtlMs;
      const sandboxExpired =
        session.sandboxSeeded && now - session.sandboxLastUsedAt > config.sandboxTtlMs;
      if (session.busy || (!sessionExpired && !sandboxExpired)) continue;
      const database = session.sandboxDatabaseName;
      const hadSandbox = session.sandboxSeeded;
      session.sandboxReserved = false;
      if (sessionExpired) sessions.delete(session.id);
      if (hadSandbox) {
        void databases.scratchClient
          .db(database)
          .dropDatabase()
          .catch((error: unknown) => {
            console.error(
              'Unable to remove an expired scratch copy:',
              error instanceof Error ? error.message : 'unknown error',
            );
          });
      }
      if (!sessionExpired) {
        session.sandboxSeeded = false;
        session.playgroundMode = 'read';
        session.tombstones.clear();
        delete session.state.lastCursor;
      }
    }
  }, 10 * 60_000);
  janitor.unref();

  server.listen(config.port, '0.0.0.0', () => {
    console.log('CRUD Quest server listening on port ' + String(config.port));
  });

  const shutdown = () => {
    clearInterval(janitor);
    server.close(() => {
      void databases.close().finally(() => process.exit(0));
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  console.error(
    'CRUD Quest server could not start:',
    error instanceof Error ? error.message : 'unknown error',
  );
  process.exitCode = 1;
});
