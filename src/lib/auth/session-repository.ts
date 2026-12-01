import { createHash, randomBytes } from 'node:crypto';
import { getDatabaseEnv } from '@/lib/env/database';
import type { DatabaseExecutor } from '@/lib/db/transaction';
import type { LocalSession } from './auth-types';

export interface SessionRepositoryOptions {
  now?: () => Date;
  ttlSeconds?: number;
  tokenFactory?: () => string;
}

function resolveOptions(options?: SessionRepositoryOptions): Required<SessionRepositoryOptions> {
  const env = options?.ttlSeconds ? null : getDatabaseEnv();
  return {
    now: options?.now ?? (() => new Date()),
    ttlSeconds: options?.ttlSeconds ?? env?.AUTH_SESSION_TTL_SECONDS ?? 28_800,
    tokenFactory: options?.tokenFactory ?? (() => randomBytes(32).toString('base64url')),
  };
}

function hashSessionToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export async function createSession(
  db: DatabaseExecutor,
  userId: string,
  options?: SessionRepositoryOptions
): Promise<{ token: string; id: string; expiresAt: string }> {
  const resolved = resolveOptions(options);
  const token = resolved.tokenFactory();
  const expiresAt = new Date(
    resolved.now().getTime() + resolved.ttlSeconds * 1000
  ).toISOString();
  const result = await db.query<{ id: string; expires_at: string }>(
    `INSERT INTO auth.sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)
     RETURNING id, expires_at`,
    [userId, hashSessionToken(token), expiresAt]
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error('AUTH_SESSION_CREATE_FAILED');
  }

  return { token, id: row.id, expiresAt: row.expires_at };
}

export async function findSession(
  db: DatabaseExecutor,
  rawToken: string,
  options?: SessionRepositoryOptions
): Promise<LocalSession | null> {
  const resolved = resolveOptions(options);
  const result = await db.query<{
    id: string;
    user_id: string;
    expires_at: string;
  }>(
    `UPDATE auth.sessions
     SET last_seen_at = $2
     WHERE token_hash = $1
       AND revoked_at IS NULL
       AND expires_at > $2
     RETURNING id, user_id, expires_at`,
    [hashSessionToken(rawToken), resolved.now().toISOString()]
  );
  const row = result.rows[0];
  return row
    ? { id: row.id, userId: row.user_id, expiresAt: row.expires_at }
    : null;
}

export async function revokeSession(
  db: DatabaseExecutor,
  rawToken: string,
  options?: SessionRepositoryOptions
): Promise<void> {
  const resolved = resolveOptions(options);
  await db.query(
    `UPDATE auth.sessions
     SET revoked_at = $2
     WHERE token_hash = $1
       AND revoked_at IS NULL`,
    [hashSessionToken(rawToken), resolved.now().toISOString()]
  );
}
