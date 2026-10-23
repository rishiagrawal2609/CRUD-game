import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ExecutionResult, ExecutorState, TombstoneRegistry } from '@crud-quest/executor';

export interface PlayerSession {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  playgroundMode: 'read' | 'write';
  sandboxDatabaseName: string;
  sandboxSeeded: boolean;
  sandboxReserved: boolean;
  sandboxLastUsedAt: number;
  activeChallengeId?: string;
  lastChallengeRun?: { id: string; source: string; result: ExecutionResult };
  tombstones: TombstoneRegistry;
  state: ExecutorState;
  busy: boolean;
}

export class SessionRegistry {
  private readonly sessions = new Map<string, PlayerSession>();

  create(id = randomBytes(16).toString('hex')): PlayerSession {
    const now = Date.now();
    const session: PlayerSession = {
      id,
      createdAt: now,
      lastSeenAt: now,
      playgroundMode: 'read',
      sandboxDatabaseName: 'sbx_' + createHash('sha256').update(id).digest('hex').slice(0, 16),
      sandboxSeeded: false,
      sandboxReserved: false,
      sandboxLastUsedAt: now,
      tombstones: new Map(),
      state: {},
      busy: false,
    };
    this.sessions.set(id, session);
    return session;
  }

  get(id: string): PlayerSession | undefined {
    return this.sessions.get(id);
  }

  delete(id: string): void {
    this.sessions.delete(id);
  }

  values(): IterableIterator<PlayerSession> {
    return this.sessions.values();
  }

  get activeSandboxes(): number {
    let count = 0;
    for (const session of this.sessions.values())
      if (session.sandboxSeeded || session.sandboxReserved) count++;
    return count;
  }
}

export function sessionMiddleware(
  sessions: SessionRegistry,
  secret: string,
  secure: boolean,
  maxAgeMs: number,
) {
  return (request: Request, response: Response, next: NextFunction): void => {
    const supplied = readCookie(request, 'sid');
    const verifiedId = supplied ? verifySessionId(supplied, secret) : undefined;
    const existing = verifiedId ? sessions.get(verifiedId) : undefined;
    const session = existing ?? sessions.create();
    session.lastSeenAt = Date.now();
    response.setHeader('Set-Cookie', makeCookie(session.id, secret, secure, maxAgeMs));
    response.locals.session = session;
    next();
  };
}

function makeCookie(id: string, secret: string, secure: boolean, maxAgeMs: number): string {
  const signed = id + '.' + sign(id, secret);
  const maxAge = Math.floor(maxAgeMs / 1000);
  return [
    'sid=' + encodeURIComponent(signed),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + String(maxAge),
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

function sign(id: string, secret: string): string {
  return createHmac('sha256', secret).update(id).digest('base64url');
}

function verifySessionId(value: string, secret: string): string | undefined {
  const separator = value.lastIndexOf('.');
  if (separator < 0) return undefined;
  const id = value.slice(0, separator);
  const supplied = value.slice(separator + 1);
  if (!/^[a-f0-9]{32}$/.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(supplied)) return undefined;
  const expected = sign(id, secret);
  if (!timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return undefined;
  return id;
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const item = part.trim();
    if (!item.startsWith(name + '=')) continue;
    try {
      return decodeURIComponent(item.slice(name.length + 1));
    } catch {
      return undefined;
    }
  }
  return undefined;
}
