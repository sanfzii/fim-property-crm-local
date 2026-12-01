import type { QueryResultRow } from 'pg';
import type { DatabaseExecutor } from './types';

/** Serialize calls made against one pg Client, even when callers use Promise.all. */
export function createQueuedExecutor(db: DatabaseExecutor): DatabaseExecutor {
  let queue: Promise<void> = Promise.resolve();
  return {
    query<T extends QueryResultRow>(text: string, values?: unknown[]) {
      const result = queue.then(() => db.query<T>(text, values));
      queue = result.then(() => undefined, () => undefined);
      return result;
    },
  };
}
