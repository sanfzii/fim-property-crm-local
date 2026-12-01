import { readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

function loadEnvFiles(): void {
  for (const fileName of ['.env.local', '.env']) {
    const filePath = path.resolve(process.cwd(), fileName);
    try {
      const content = readFileSync(filePath, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const separator = line.indexOf('=');
        if (separator <= 0) continue;
        const key = line.slice(0, separator).trim();
        const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
        if (!process.env[key] && value) process.env[key] = value;
      }
    } catch {
      // File env bersifat opsional; environment proses tetap dipakai.
    }
  }
}

async function main(): Promise<void> {
  loadEnvFiles();
  const connectionString = process.env.DATABASE_ADMIN_URL;
  if (!connectionString) {
    throw new Error('DATABASE_ADMIN_URL wajib diisi untuk menjalankan migrasi lokal.');
  }

  const migrationDir = path.resolve(process.cwd(), 'database/migrations');
  const files = (await readdir(migrationDir))
    .filter((fileName) => /^\d+_.+\.sql$/.test(fileName))
    .sort();
  const pool = new Pool({ connectionString, max: 2 });

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.local_migration_history (
        filename TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    for (const fileName of files) {
      const sql = await readFile(path.join(migrationDir, fileName), 'utf8');
      const checksum = await import('node:crypto').then(({ createHash }) =>
        createHash('sha256').update(sql).digest('hex')
      );
      const existing = await pool.query<{ checksum: string }>(
        `SELECT checksum FROM public.local_migration_history WHERE filename = $1`,
        [fileName]
      );
      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(`Checksum migrasi berubah setelah diterapkan: ${fileName}`);
        }
        continue;
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const migrationSql = sql
          .replace(/(^|\r?\n)\s*BEGIN;\s*/i, '$1')
          .replace(/\s*COMMIT;\s*$/i, '\n');
        await client.query(migrationSql);
        await client.query(
          `INSERT INTO public.local_migration_history (filename, checksum)
           VALUES ($1, $2)`,
          [fileName, checksum]
        );
        await client.query('COMMIT');
        console.info(`Applied ${fileName}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
