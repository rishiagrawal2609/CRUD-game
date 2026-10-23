import { ROOT_ENV_FILE } from './config.js';

/** Loads the repo-root `.env` if it exists. Variables already set in the environment win. */
export function loadRootEnv(): void {
  try {
    process.loadEnvFile(ROOT_ENV_FILE);
  } catch {
    // No .env file: rely on the real environment.
  }
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  return value;
}
