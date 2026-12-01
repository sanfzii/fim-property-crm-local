import 'server-only';
import { Pool } from 'pg';
import { getDatabaseEnv } from '@/lib/env/database';
import type { DatabasePool } from './types';

let pool: Pool | null = null;
let adminPool: Pool | null = null;

export function getDbPool(): DatabasePool {
  if (!pool) {
    const env = getDatabaseEnv();
    pool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }

  return pool;
}

export function getDbAdminPool(): DatabasePool {
  if (!adminPool) {
    const env = getDatabaseEnv();
    if (!env.DATABASE_ADMIN_URL) {
      throw new Error('[DATABASE_ENV_CONFIGURATION_ERROR] DATABASE_ADMIN_URL is required for administrator operations.');
    }
    adminPool = new Pool({
      connectionString: env.DATABASE_ADMIN_URL,
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }

  return adminPool;
}

export async function closeDbPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
  if (adminPool) {
    await adminPool.end();
    adminPool = null;
  }
}
