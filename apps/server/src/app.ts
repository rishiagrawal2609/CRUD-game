import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express, {
  type ErrorRequestHandler,
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import helmet from 'helmet';
import { BSON, type Db, type Document } from 'mongodb';
import { getChallenge, getChallengesForTrack, type Challenge } from '@crud-quest/content';
import {
  sourceUsesWriteMethod,
  execute,
  ExecutorError,
  type ExecutionResult,
  type TombstoneRegistry,
} from '@crud-quest/executor';
import { gradeChallenge } from '@crud-quest/grader';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import type { RuntimeDatabases } from './db.js';
import { resetPlayground, seedDatabaseFromLibrary, seedPlayground } from './sandbox.js';
import { sessionMiddleware, SessionRegistry, type PlayerSession } from './sessions.js';

const runRequestSchema = z.object({ code: z.string().max(10 * 1024) }).strict();
const trackSchema = z.enum(['beginner', 'sql']);
const MAX_SANDBOX_BYTES = 20 * 1024 * 1024;
const PLAYGROUND_METHODS = [
  'find',
  'findOne',
  'countDocuments',
  'estimatedDocumentCount',
  'distinct',
  'insertOne',
  'insertMany',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];
const webRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url));

export function createApp(
  config: AppConfig,
  databases: RuntimeDatabases,
  sessions: SessionRegistry,
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: config.mode === 'local' ? false : undefined }));
  app.use((request, response, next) => {
    response.setHeader('X-Request-ID', cryptoRandomId());
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      !isAllowedOrigin(request, config)
    ) {
      response.status(403).json({
        error: { code: 'ORIGIN_BLOCKED', message: 'This request origin is not allowed.' },
      });
      return;
    }
    next();
  });
  app.use(express.json({ limit: '16kb', strict: true }));

  app.get('/healthz', (_request, response) => response.json({ status: 'ok' }));
  app.get('/readyz', async (_request, response) => {
    try {
      await Promise.all([
        databases.libraryDb.command({ ping: 1 }),
        databases.scratchClient.db('admin').command({ ping: 1 }),
      ]);
      response.json({ status: 'ready', datasetVersion: databases.datasetVersion });
    } catch {
      response.status(503).json({ status: 'not-ready' });
    }
  });

  const api = express.Router();
  const referenceOutcomes = new Map<string, Promise<ReferenceOutcome>>();
  api.use(
    sessionMiddleware(
      sessions,
      config.sessionSecret,
      config.mode === 'hosted',
      config.sessionTtlMs,
    ),
  );
  api.get('/challenges', (request, response) => {
    const parsed = trackSchema.safeParse(request.query.track);
    if (!parsed.success) {
      response
        .status(400)
        .json({ error: { code: 'INVALID_TRACK', message: 'Choose the beginner or SQL track.' } });
      return;
    }
    response.json({
      track: parsed.data,
      challenges: getChallengesForTrack(parsed.data).map(publicChallenge),
    });
  });
  api.post(
    '/challenges/:id/run',
    challengeHandler(config, databases, sessions, referenceOutcomes, false),
  );
  api.post(
    '/challenges/:id/submit',
    challengeHandler(config, databases, sessions, referenceOutcomes, true),
  );
  api.post('/challenges/:id/reset', challengeResetHandler(config, databases, sessions));
  api.get('/playground', (_request, response) => {
    const session = getSession(response);
    response.json({ mode: session.playgroundMode, hasCopy: session.sandboxSeeded });
  });
  api.post('/playground/run', async (request, response, next) => {
    const parsed = runRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: 'INVALID_REQUEST', message: 'Provide query text of 10 KB or less.' },
      });
      return;
    }
    const session = getSession(response);
    if (session.busy) {
      response.status(409).json({
        error: {
          code: 'RUN_IN_PROGRESS',
          message: 'A query is already running for this session.',
        },
      });
      return;
    }
    session.busy = true;
    delete session.activeChallengeId;
    try {
      let wantsWrite = false;
      try {
        wantsWrite = sourceUsesWriteMethod(parsed.data.code);
      } catch {
        // execute() below returns the parser's structured error without creating a sandbox.
      }
      if (wantsWrite && !session.sandboxSeeded) {
        if (sessions.activeSandboxes >= config.sandboxMaxActive) {
          response.status(503).json({
            error: {
              code: 'SANDBOX_BUSY',
              message: 'The scratch copies are full. Try again shortly.',
            },
          });
          return;
        }
        session.sandboxReserved = true;
        try {
          await seedPlayground(databases, session);
        } finally {
          session.sandboxReserved = false;
        }
      }

      const mode = session.sandboxSeeded ? 'write' : 'read';
      const result = await execute(parsed.data.code, {
        mode,
        libraryDb: databases.libraryDb,
        scratchDb: databases.scratchClient.db(session.sandboxDatabaseName),
        collectionMap: databases.collectionMap,
        allowedMethods: PLAYGROUND_METHODS,
        tombstones: session.tombstones,
        state: session.state,
      });
      if (wantsWrite && session.sandboxSeeded) {
        let sizeBytes: number;
        try {
          const stats = await databases.scratchClient
            .db(session.sandboxDatabaseName)
            .command({ dbStats: 1, maxTimeMS: 2000 });
          sizeBytes = Number(stats.dataSize);
        } catch {
          await resetPlayground(databases, session);
          response.json({
            mode: 'read',
            outputs: [],
            error: {
              code: 'SANDBOX_CHECK_FAILED',
              message: 'Your copy was reset because its size could not be checked.',
            },
            stats: result.stats,
          });
          return;
        }
        if (!Number.isFinite(sizeBytes) || sizeBytes > MAX_SANDBOX_BYTES) {
          await resetPlayground(databases, session);
          response.json({
            mode: 'read',
            outputs: [],
            error: {
              code: 'SANDBOX_SIZE_LIMIT',
              message:
                'Your copy grew beyond 20 MB and was reset. Start with fewer changes, then reset when you need a fresh copy.',
            },
            stats: result.stats,
          });
          return;
        }
      }
      session.sandboxLastUsedAt = session.sandboxSeeded ? Date.now() : session.sandboxLastUsedAt;
      response.json({
        mode,
        outputs: result.outputs,
        ...(result.error ? { error: result.error } : {}),
        stats: result.stats,
      });
    } catch (error) {
      next(error);
    } finally {
      session.busy = false;
    }
  });
  api.post('/playground/reset', async (_request, response, next) => {
    const session = getSession(response);
    if (session.busy) {
      response.status(409).json({
        error: {
          code: 'RUN_IN_PROGRESS',
          message: 'Wait for the running query to finish before resetting.',
        },
      });
      return;
    }
    session.busy = true;
    try {
      await resetPlayground(databases, session);
      response.json({ mode: session.playgroundMode, hasCopy: session.sandboxSeeded });
    } catch (error) {
      next(error);
    } finally {
      session.busy = false;
    }
  });
  app.use('/api', api);

  if (existsSync(webRoot))
    app.use(express.static(webRoot, { index: 'index.html', fallthrough: true }));
  if (existsSync(webRoot)) {
    app.use((request, response, next) => {
      if (request.method === 'GET' && request.accepts('html') && !request.path.startsWith('/api')) {
        response.sendFile(webRoot + '/index.html');
        return;
      }
      next();
    });
  }
  app.use((_request, response) =>
    response
      .status(404)
      .json({ error: { code: 'NOT_FOUND', message: 'The requested route was not found.' } }),
  );

  const errors: ErrorRequestHandler = (
    error: unknown,
    _request: Request,
    response: Response,
    _next,
  ) => {
    if (response.headersSent) return;
    if (error instanceof SyntaxError) {
      response.status(400).json({
        error: { code: 'INVALID_JSON', message: 'The request body must contain valid JSON.' },
      });
      return;
    }
    const requestId = String(response.getHeader('X-Request-ID') ?? 'unknown');
    console.error(
      'Request failed (' + requestId + '):',
      error instanceof Error ? error.message : 'unknown error',
    );
    const detail =
      error instanceof ExecutorError
        ? {
            code: error.code,
            message: error.message,
            ...(error.location ? { location: error.location } : {}),
          }
        : { code: 'SERVER_ERROR', message: 'The request could not be completed.' };
    response.status(500).json({ error: detail });
  };
  app.use(errors);
  return app;
}

function publicChallenge(challenge: Challenge) {
  return {
    id: challenge.id,
    level: challenge.level,
    track: challenge.track,
    order: challenge.order,
    title: challenge.title,
    objective: challenge.objective,
    story: challenge.story,
    task: challenge.task,
    ...(challenge.sqlEquivalent ? { sqlEquivalent: challenge.sqlEquivalent } : {}),
    mode: challenge.mode,
    starter: challenge.starter,
    ...(challenge.providedData ? { providedData: challenge.providedData } : {}),
    hints: challenge.hints,
    concept: challenge.concept,
    outcome: challenge.outcome,
  };
}

interface ReferenceOutcome {
  execution: ExecutionResult;
  collections: Readonly<Record<string, readonly Document[]>>;
}

function challengeHandler(
  config: AppConfig,
  databases: RuntimeDatabases,
  sessions: SessionRegistry,
  referenceOutcomes: Map<string, Promise<ReferenceOutcome>>,
  submit: boolean,
) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const challenge = getChallenge(String(request.params.id ?? ''));
    if (!challenge) {
      response.status(404).json({
        error: { code: 'CHALLENGE_NOT_FOUND', message: 'That challenge is not available yet.' },
      });
      return;
    }
    const parsed = runRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({
        error: { code: 'INVALID_REQUEST', message: 'Provide query text of 10 KB or less.' },
      });
      return;
    }
    const session = getSession(response);
    if (session.busy) {
      response.status(409).json({
        error: {
          code: 'RUN_IN_PROGRESS',
          message: 'A query is already running for this session.',
        },
      });
      return;
    }
    session.busy = true;
    try {
      if (session.lastChallengeRun?.id !== challenge.id) delete session.lastChallengeRun;
      if (challenge.mode === 'write') {
        if (!session.sandboxSeeded && sessions.activeSandboxes >= config.sandboxMaxActive) {
          response.status(503).json({
            error: {
              code: 'SANDBOX_BUSY',
              message: 'The scratch copies are full. Try again shortly.',
            },
          });
          return;
        }
        if (!session.sandboxSeeded || session.activeChallengeId !== challenge.id) {
          if (session.sandboxSeeded) await resetPlayground(databases, session);
          session.sandboxReserved = true;
          try {
            await seedPlayground(databases, session);
            session.activeChallengeId = challenge.id;
          } finally {
            session.sandboxReserved = false;
          }
        }
        session.sandboxLastUsedAt = Date.now();
      } else if (session.activeChallengeId) {
        delete session.activeChallengeId;
      }

      const context = {
        mode: challenge.mode,
        libraryDb: databases.libraryDb,
        scratchDb: databases.scratchClient.db(session.sandboxDatabaseName),
        collectionMap: challenge.collections,
        allowedMethods: challenge.allowedMethods,
        tombstones: session.tombstones,
        state: session.state,
      } as const;
      const previousRun = session.lastChallengeRun;
      const reusePreviousRun =
        submit &&
        challenge.mode === 'write' &&
        previousRun?.id === challenge.id &&
        previousRun.source === parsed.data.code;
      const result = reusePreviousRun
        ? previousRun.result
        : await execute(parsed.data.code, context);
      if (challenge.mode === 'write' && (!submit || !reusePreviousRun))
        session.lastChallengeRun = { id: challenge.id, source: parsed.data.code, result };
      if (challenge.mode === 'write' && sourceMayWrite(parsed.data.code)) {
        const quotaError = await enforceScratchQuota(databases, session);
        if (quotaError) {
          response.json({
            mode: 'read',
            outputs: [],
            error: { code: quotaError.code, message: quotaError.message },
            stats: result.stats,
          });
          return;
        }
      }
      if (!submit) {
        response.json({
          mode: challenge.mode,
          outputs: result.outputs,
          ...(result.error ? { error: result.error } : {}),
          stats: result.stats,
        });
        return;
      }
      const expected = await getReferenceOutcome(databases, challenge, referenceOutcomes);
      const snapshots =
        challenge.mode === 'write'
          ? {
              actual: await readChallengeCollections(
                databases.scratchClient.db(session.sandboxDatabaseName),
                challenge,
                session.tombstones,
              ),
              expected: expected.collections,
            }
          : { actual: {}, expected: expected.collections };
      const grade = gradeChallenge(
        challenge,
        parsed.data.code,
        result,
        expected.execution,
        snapshots,
      );
      response.json({
        mode: challenge.mode,
        outputs: result.outputs,
        ...(result.error ? { error: result.error } : {}),
        stats: result.stats,
        ...grade,
      });
    } catch (error) {
      next(error);
    } finally {
      session.busy = false;
    }
  };
}

function challengeResetHandler(
  config: AppConfig,
  databases: RuntimeDatabases,
  sessions: SessionRegistry,
) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const challenge = getChallenge(String(request.params.id ?? ''));
    if (!challenge || challenge.mode !== 'write') {
      response.status(404).json({
        error: { code: 'CHALLENGE_NOT_FOUND', message: 'That write challenge is not available.' },
      });
      return;
    }
    const session = getSession(response);
    if (session.busy) {
      response.status(409).json({
        error: {
          code: 'RUN_IN_PROGRESS',
          message: 'Wait for the running query to finish before resetting.',
        },
      });
      return;
    }
    if (!session.sandboxSeeded && sessions.activeSandboxes >= config.sandboxMaxActive) {
      response.status(503).json({
        error: { code: 'SANDBOX_BUSY', message: 'The scratch copies are full. Try again shortly.' },
      });
      return;
    }
    session.busy = true;
    try {
      if (session.sandboxSeeded) await resetPlayground(databases, session);
      session.sandboxReserved = true;
      try {
        await seedPlayground(databases, session);
        session.activeChallengeId = challenge.id;
      } finally {
        session.sandboxReserved = false;
      }
      response.json({ mode: 'write', hasCopy: true });
    } catch (error) {
      next(error);
    } finally {
      session.busy = false;
    }
  };
}

function sourceMayWrite(source: string): boolean {
  try {
    return sourceUsesWriteMethod(source);
  } catch {
    return false;
  }
}

async function enforceScratchQuota(
  databases: RuntimeDatabases,
  session: PlayerSession,
): Promise<{ code: string; message: string } | undefined> {
  try {
    const stats = await databases.scratchClient
      .db(session.sandboxDatabaseName)
      .command({ dbStats: 1, maxTimeMS: 2000 });
    const bytes = Number(stats.dataSize);
    if (Number.isFinite(bytes) && bytes <= MAX_SANDBOX_BYTES) return undefined;
  } catch {
    await resetPlayground(databases, session);
    return {
      code: 'SANDBOX_CHECK_FAILED',
      message: 'Your copy was reset because its size could not be checked.',
    };
  }
  await resetPlayground(databases, session);
  return {
    code: 'SANDBOX_SIZE_LIMIT',
    message:
      'Your copy grew beyond 20 MB and was reset. Start with fewer changes, then reset for a fresh copy.',
  };
}

function getReferenceOutcome(
  databases: RuntimeDatabases,
  challenge: Challenge,
  cache: Map<string, Promise<ReferenceOutcome>>,
): Promise<ReferenceOutcome> {
  const existing = cache.get(challenge.id);
  if (existing) return existing;
  const pending = buildReferenceOutcome(databases, challenge).catch((error: unknown) => {
    cache.delete(challenge.id);
    throw error;
  });
  cache.set(challenge.id, pending);
  return pending;
}

async function buildReferenceOutcome(
  databases: RuntimeDatabases,
  challenge: Challenge,
): Promise<ReferenceOutcome> {
  if (challenge.mode === 'read') {
    const execution = await execute(challenge.reference, {
      mode: 'read',
      libraryDb: databases.libraryDb,
      scratchDb: databases.scratchClient.db('reference_read_only'),
      collectionMap: challenge.collections,
      allowedMethods: challenge.allowedMethods,
      tombstones: new Map(),
      state: {},
    });
    if (execution.error) throw new Error('Reference query failed for ' + challenge.id + '.');
    return { execution, collections: {} };
  }

  const databaseName = 'ref_' + randomUUID().replaceAll('-', '');
  const physicalCollections = [...new Set(Object.values(challenge.collections))];
  await seedDatabaseFromLibrary(databases, databaseName, physicalCollections);
  try {
    const tombstones: TombstoneRegistry = new Map();
    const execution = await execute(challenge.reference, {
      mode: 'write',
      libraryDb: databases.libraryDb,
      scratchDb: databases.scratchClient.db(databaseName),
      collectionMap: challenge.collections,
      allowedMethods: challenge.allowedMethods,
      tombstones,
      state: {},
    });
    if (execution.error) throw new Error('Reference query failed for ' + challenge.id + '.');
    const collections = await readChallengeCollections(
      databases.scratchClient.db(databaseName),
      challenge,
      tombstones,
    );
    return { execution, collections };
  } finally {
    await databases.scratchClient
      .db(databaseName)
      .dropDatabase()
      .catch(() => undefined);
  }
}

async function readChallengeCollections(
  db: Db,
  challenge: Challenge,
  tombstones: TombstoneRegistry,
): Promise<Record<string, readonly Document[]>> {
  const names = new Set(
    challenge.checks.flatMap((check) =>
      check.type === 'collectionState' ? check.collections : [],
    ),
  );
  const snapshots: Record<string, readonly Document[]> = {};
  for (const virtualName of names) {
    const physicalName = challenge.collections[virtualName];
    if (!physicalName) throw new Error('Challenge references an unknown collection.');
    const deleted = tombstones.get(virtualName) ?? new Map<string, unknown>();
    const documents = await db.collection(physicalName).find({}).maxTimeMS(5000).toArray();
    snapshots[virtualName] = documents.filter((document) => {
      const key = BSON.EJSON.stringify(document._id, { relaxed: false });
      return !deleted.has(key);
    });
  }
  return snapshots;
}

function getSession(response: Response): PlayerSession {
  return response.locals.session as PlayerSession;
}

function isAllowedOrigin(request: Request, config: AppConfig): boolean {
  const origin = request.get('origin');
  if (!origin) return true;
  try {
    const value = new URL(origin);
    if (config.mode === 'hosted') return value.origin === new URL(config.publicUrl).origin;
    return value.hostname === 'localhost' || value.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function cryptoRandomId(): string {
  return randomUUID();
}
