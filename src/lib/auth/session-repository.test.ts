import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseExecutor } from '@/lib/db/transaction';
import {
  createSession,
  findSession,
  revokeSession,
  type SessionRepositoryOptions,
} from './session-repository';

function createFakeDatabase(rows: unknown[] = []) {
  const calls: Array<{ text: string; values?: unknown[] }> = [];
  const db: DatabaseExecutor = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values?: unknown[]
    ) {
      calls.push(values === undefined ? { text } : { text, values });
      return { rows: rows as T[], rowCount: rows.length };
    },
  };

  return { db, calls };
}

const options: SessionRepositoryOptions = {
  now: () => new Date('2026-11-25T10:00:00.000Z'),
  ttlSeconds: 3600,
  tokenFactory: () => 'raw-session-token-for-test',
};

describe('local session repository', () => {
  it('stores only a hash of an opaque token and returns its expiry', async () => {
    const fake = createFakeDatabase([
      { id: '22222222-2222-4222-8222-222222222222', expires_at: '2026-11-25T11:00:00.000Z' },
    ]);

    const session = await createSession(
      fake.db,
      '11111111-1111-4111-8111-111111111111',
      options
    );

    assert.equal(session.token, 'raw-session-token-for-test');
    assert.equal(session.expiresAt, '2026-11-25T11:00:00.000Z');
    assert.equal(fake.calls.length, 1);
    assert.match(fake.calls[0]?.text ?? '', /INSERT INTO auth\.sessions/);
    assert.notEqual(fake.calls[0]?.values?.[1], session.token);
    assert.equal(fake.calls[0]?.values?.[0], '11111111-1111-4111-8111-111111111111');
  });

  it('finds and revokes a session by hashing the raw cookie token', async () => {
    const fake = createFakeDatabase([
      {
        id: '22222222-2222-4222-8222-222222222222',
        user_id: '11111111-1111-4111-8111-111111111111',
        expires_at: '2026-11-25T11:00:00.000Z',
      },
    ]);

    const session = await findSession(fake.db, 'raw-session-token-for-test', options);
    assert.deepEqual(session, {
      id: '22222222-2222-4222-8222-222222222222',
      userId: '11111111-1111-4111-8111-111111111111',
      expiresAt: '2026-11-25T11:00:00.000Z',
    });

    await revokeSession(fake.db, 'raw-session-token-for-test', options);
    assert.equal(fake.calls.length, 2);
    assert.match(fake.calls[0]?.text ?? '', /UPDATE auth\.sessions/);
    assert.match(fake.calls[1]?.text ?? '', /UPDATE auth\.sessions/);
    assert.equal(fake.calls[0]?.values?.[0], fake.calls[1]?.values?.[0]);
  });
});
