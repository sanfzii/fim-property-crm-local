import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DatabaseExecutor } from './types';
import { createQueuedExecutor } from './queued-executor';

describe('queued database executor', () => {
  it('serializes concurrent callers that share a single pg client', async () => {
    let active = 0;
    let maxActive = 0;
    const raw: DatabaseExecutor = {
      async query(text) {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active -= 1;
        return { rows: [{ text }] as never[], rowCount: 1 };
      },
    };
    const db = createQueuedExecutor(raw);

    const result = await Promise.all([
      db.query('first'),
      db.query('second'),
      db.query('third'),
    ]);

    assert.equal(maxActive, 1);
    assert.deepEqual(result.map((item) => item.rows[0]?.text), ['first', 'second', 'third']);
  });

  it('continues the queue after a failed query', async () => {
    const calls: string[] = [];
    const raw: DatabaseExecutor = {
      async query(text) {
        calls.push(text);
        if (text === 'fails') throw new Error('query failed');
        return { rows: [] as never[], rowCount: 0 };
      },
    };
    const db = createQueuedExecutor(raw);

    const first = db.query('fails');
    const second = db.query('continues');
    await assert.rejects(first, /query failed/);
    await second;
    assert.deepEqual(calls, ['fails', 'continues']);
  });
});
