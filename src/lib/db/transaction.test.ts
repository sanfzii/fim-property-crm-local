import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withDatabaseUser, withTransaction, type DatabasePool } from './transaction';

function createFakePool() {
  const calls: Array<{ text: string; values?: unknown[] }> = [];
  let released = false;
  const client = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      values?: unknown[]
    ) {
      calls.push(values === undefined ? { text } : { text, values });
      return { rows: [{ value: 'ok' }] as unknown as T[], rowCount: 1 };
    },
    release() {
      released = true;
    },
  };

  const pool: DatabasePool = {
    async connect() {
      return client;
    },
  };

  return { pool, calls, get released() { return released; } };
}

describe('database transaction boundary', () => {
  it('commits and releases the client after a successful transaction', async () => {
    const fake = createFakePool();

    const result = await withTransaction(fake.pool, async (db) => {
      const response = await db.query<{ value: string }>('SELECT $1::text AS value', ['ok']);
      return response.rows[0]?.value;
    });

    assert.equal(result, 'ok');
    assert.deepEqual(fake.calls, [
      { text: 'BEGIN' },
      { text: 'SELECT $1::text AS value', values: ['ok'] },
      { text: 'COMMIT' },
    ]);
    assert.equal(fake.released, true);
  });

  it('sets the authenticated database user and rolls back when work fails', async () => {
    const fake = createFakePool();
    const expected = new Error('boom');

    await assert.rejects(
      withDatabaseUser(fake.pool, '11111111-1111-4111-8111-111111111111', async () => {
        throw expected;
      }),
      expected
    );

    assert.deepEqual(fake.calls, [
      { text: 'BEGIN' },
      {
        text: "SELECT set_config('request.jwt.claim.sub', $1, true)",
        values: ['11111111-1111-4111-8111-111111111111'],
      },
      { text: 'ROLLBACK' },
    ]);
    assert.equal(fake.released, true);
  });
});
