import type { Db } from 'mongodb';
import type { SourceLocation } from './errors.js';

export type ExecutionMode = 'read' | 'write';
export type TombstoneCollection = Map<string, unknown>;
export type TombstoneRegistry = Map<string, TombstoneCollection>;

/** Runtime services and challenge-scoped capabilities supplied by the server. */
export interface ExecutorContext {
  mode: ExecutionMode;
  libraryDb: Db;
  scratchDb: Db;
  /** Player-visible name to physical collection name in the Library DB or scratch copy. */
  collectionMap: Readonly<Record<string, string>>;
  allowedMethods: readonly string[];
  tombstones?: TombstoneRegistry;
  libraryDatabaseName?: string;
  state?: ExecutorState;
}

/** Keep this object in the in-memory session registry to support mongosh's `it` command. */
export interface ExecutorState {
  lastCursor?: unknown;
}

export interface ExecutorOutput {
  kind: 'statement' | 'command' | 'clear';
  statement: number;
  text: string;
  value?: unknown;
}

export interface ExecutionError {
  code: string;
  message: string;
  location?: SourceLocation;
}

export interface ExecutionResult {
  outputs: ExecutorOutput[];
  lastValue?: unknown;
  error?: ExecutionError;
  stats: { ms: number; ops: number };
}
