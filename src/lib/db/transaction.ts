import type { DatabaseClient, DatabaseExecutor, DatabasePool } from './types';
import { createQueuedExecutor } from './queued-executor';

export type { DatabaseClient, DatabaseExecutor, DatabasePool } from './types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function rollbackQuietly(client: DatabaseClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Preserve the original application/database error.
  }
}

export async function withTransaction<T>(
  pool: DatabasePool,
  work: (db: DatabaseExecutor) => Promise<T>
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await work(createQueuedExecutor(client));
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  } finally {
    client.release();
  }
}

export async function withDatabaseUser<T>(
  pool: DatabasePool,
  userId: string,
  work: (db: DatabaseExecutor) => Promise<T>
): Promise<T> {
  if (!UUID_PATTERN.test(userId)) {
    throw new Error('INVALID_DATABASE_USER_ID');
  }

  return withTransaction(pool, async (db) => {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    return work(db);
  });
}

export async function withSystemTransaction<T>(
  pool: DatabasePool,
  work: (db: DatabaseExecutor) => Promise<T>
): Promise<T> {
  return withTransaction(pool, work);
}
