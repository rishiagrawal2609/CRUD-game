import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { loadRootEnv } from '@crud-quest/library';

const environmentSchema = z.object({
  APP_MODE: z.enum(['local', 'hosted']).default('local'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  LIBRARY_URI: z.string().default(''),
  LIBRARY_DB_NAME: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .default('library_2026_1'),
  SCRATCH_URI: z.string().default(''),
  SESSION_SECRET: z.string().default(''),
  SESSION_TTL_MINUTES: z.coerce.number().int().positive().optional(),
  SANDBOX_TTL_MINUTES: z.coerce.number().int().positive().optional(),
  SANDBOX_MAX_ACTIVE: z.coerce.number().int().positive().optional(),
});

export interface AppConfig {
  mode: 'local' | 'hosted';
  port: number;
  publicUrl: string;
  libraryUri: string;
  libraryDbName: string;
  scratchUri: string;
  sessionSecret: string;
  sessionTtlMs: number;
  sandboxTtlMs: number;
  sandboxMaxActive: number;
}

export function loadConfig(): AppConfig {
  loadRootEnv();
  const result = environmentSchema.safeParse(process.env);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error('Server environment has invalid settings: ' + fields);
  }

  const values = result.data;
  if (values.APP_MODE === 'hosted' && !values.LIBRARY_URI) {
    throw new Error('LIBRARY_URI is required in hosted mode.');
  }
  if (values.APP_MODE === 'hosted' && !values.SCRATCH_URI) {
    throw new Error('SCRATCH_URI is required in hosted mode.');
  }
  if (values.APP_MODE === 'hosted' && values.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters in hosted mode.');
  }

  return {
    mode: values.APP_MODE,
    port: values.PORT,
    publicUrl: values.PUBLIC_URL,
    libraryUri: values.LIBRARY_URI,
    libraryDbName: values.LIBRARY_DB_NAME,
    scratchUri: values.SCRATCH_URI,
    sessionSecret: values.SESSION_SECRET || randomBytes(32).toString('base64url'),
    sessionTtlMs:
      (values.SESSION_TTL_MINUTES ?? (values.APP_MODE === 'hosted' ? 240 : 480)) * 60_000,
    sandboxTtlMs:
      (values.SANDBOX_TTL_MINUTES ?? (values.APP_MODE === 'hosted' ? 120 : 240)) * 60_000,
    sandboxMaxActive: values.SANDBOX_MAX_ACTIVE ?? (values.APP_MODE === 'hosted' ? 1000 : 200),
  };
}
