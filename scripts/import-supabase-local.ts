import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { hashPassword } from '../src/lib/auth/password';

function loadEnv(): void {
  const content = readFileSync(path.resolve(process.cwd(), '.env.local'), 'utf8');
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    const separator = line.indexOf('=');
    if (!line || line.startsWith('#') || separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) process.env[key] = value;
  }
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const table = (schema: string, name: string) => `${quote(schema)}.${quote(name)}`;

async function main(): Promise<void> {
  loadEnv();
  const sourceUrl = process.env.SUPABASE_DB_URL;
  const targetUrl = process.env.DATABASE_ADMIN_URL;
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password) throw new Error('SEED_DEMO_PASSWORD wajib diisi sebelum mengimpor akun lokal.');
  if (!sourceUrl || !targetUrl) throw new Error('SUPABASE_DB_URL dan DATABASE_ADMIN_URL wajib diisi.');
  if (password.length < 8) throw new Error('SEED_DEMO_PASSWORD minimal 8 karakter.');

  const source = new Pool({ connectionString: sourceUrl, max: 1, connectionTimeoutMillis: 10000 });
  const target = new Pool({ connectionString: targetUrl, max: 1, connectionTimeoutMillis: 10000 });
  const client = await target.connect();
  try {
    await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const sourceTables = await source.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`
    );
    const targetTables = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> 'local_migration_history' ORDER BY table_name`
    );
    const sourceNames = new Set(sourceTables.rows.map((r) => r.table_name));
    const names = targetTables.rows.map((r) => r.table_name).filter((name) => sourceNames.has(name));
    if (names.length === 0) throw new Error('Tidak ada tabel bisnis yang cocok antara Supabase dan lokal.');

    const edges = await client.query<{ child: string; parent: string }>(
      `SELECT child.relname AS child, parent.relname AS parent
       FROM pg_constraint c JOIN pg_class child ON child.oid=c.conrelid
       JOIN pg_namespace cn ON cn.oid=child.relnamespace
       JOIN pg_class parent ON parent.oid=c.confrelid
       JOIN pg_namespace pn ON pn.oid=parent.relnamespace
       WHERE c.contype='f' AND cn.nspname='public' AND pn.nspname='public'`
    );
    const ordered: string[] = [];
    const pending = new Set(names);
    while (pending.size) {
      const ready = [...pending].filter((name) =>
        edges.rows.every((edge) => edge.child !== name || edge.parent === name || !pending.has(edge.parent))
      );
      if (!ready.length) throw new Error(`Relasi tabel melingkar tidak dapat diurutkan: ${[...pending].join(', ')}`);
      for (const name of ready) { ordered.push(name); pending.delete(name); }
    }

    const srcAuthColumns = await source.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema='auth' AND table_name='users' ORDER BY ordinal_position`
    );
    const dstAuthColumns = await client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema='auth' AND table_name='users' ORDER BY ordinal_position`
    );
    const userCols = dstAuthColumns.rows.map((r) => r.column_name).filter((name) => srcAuthColumns.rows.some((r) => r.column_name === name));
    const users = await source.query(`SELECT ${userCols.map(quote).join(',')} FROM auth.users WHERE deleted_at IS NULL`);
    const preparedUsers = await Promise.all(users.rows.map(async (row) => ({ ...row, encrypted_password: await hashPassword(password), is_active: !row.banned_until })));

    const columnMap = new Map<string, string[]>();
    for (const name of names) {
      const [src, dst] = await Promise.all([
        source.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [name]),
        client.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [name]),
      ]);
      const srcSet = new Set(src.rows.map((r) => r.column_name));
      columnMap.set(name, dst.rows.map((r) => r.column_name).filter((col) => srcSet.has(col)));
    }

    await client.query('BEGIN');
    const truncates = [table('auth', 'sessions'), table('auth', 'users'), ...names.map((name) => table('public', name))];
    await client.query(`TRUNCATE ${truncates.join(', ')} RESTART IDENTITY CASCADE`);

    const imported: Record<string, number> = {};
    const bookingStatusSnapshots: Array<{ id: string; status: string }> = [];
    const scheduleSnapshots: Array<{ id: string; verified_paid_amount: unknown; remaining_amount: unknown; status: string; paid_at: unknown }> = [];
    const authColumns = userCols.filter((col) => col !== 'encrypted_password' && col !== 'is_active');
    if (dstAuthColumns.rows.some((r) => r.column_name === 'is_active')) authColumns.push('is_active');
    if (dstAuthColumns.rows.some((r) => r.column_name === 'encrypted_password')) authColumns.push('encrypted_password');
    const aCols = [...new Set(authColumns)];
    for (const row of preparedUsers) {
      const vals = aCols.map((col) => (col === 'encrypted_password' ? row.encrypted_password : col === 'is_active' ? row.is_active : row[col]));
      await client.query(`INSERT INTO auth.users (${aCols.map(quote).join(',')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(',')})`, vals);
    }
    imported['auth.users'] = preparedUsers.length;

    for (const name of ordered) {
      const cols = columnMap.get(name)!;
      const rows = await source.query(`SELECT ${cols.map(quote).join(',')} FROM public.${quote(name)}`);
      for (const row of rows.rows) {
        if (name === 'bookings' && !['PENDING_FEE', 'ACTIVE'].includes(row.status)) {
          const hasPayments = await source.query('SELECT 1 FROM public.payment_records WHERE booking_id=$1 LIMIT 1', [row.id]);
          if (hasPayments.rowCount) {
            bookingStatusSnapshots.push({ id: row.id, status: row.status });
            row.status = 'PENDING_FEE';
          }
        }
        if (name === 'payment_schedules') {
          if (sourceNames.has('payment_records')) {
            scheduleSnapshots.push({ id: row.id, verified_paid_amount: row.verified_paid_amount, remaining_amount: row.remaining_amount, status: row.status, paid_at: row.paid_at });
            row.verified_paid_amount = 0;
            row.remaining_amount = row.scheduled_amount;
            row.status = 'UNPAID';
            row.paid_at = null;
          }
        }
        // Receipt triggers recalculate these aggregates as receipt rows arrive.
        if (name === 'deals' && sourceNames.has('developer_commission_receipts')) {
          if (cols.includes('commission_received_amount')) row.commission_received_amount = 0;
          if (cols.includes('developer_commission_status') && row.commission_total_snapshot != null) {
            row.developer_commission_status = 'BELUM DITERIMA';
          }
        }
        const vals = cols.map((col) => row[col]);
        await client.query(`INSERT INTO public.${quote(name)} (${cols.map(quote).join(',')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(',')})`, vals);
      }
      imported[`public.${name}`] = rows.rowCount ?? 0;
    }
    for (const booking of bookingStatusSnapshots) {
      await client.query('UPDATE public.bookings SET status=$2 WHERE id=$1', [booking.id, booking.status]);
    }
    for (const schedule of scheduleSnapshots) {
      await client.query('UPDATE public.payment_schedules SET verified_paid_amount=$2, remaining_amount=$3, status=$4, paid_at=$5 WHERE id=$1', [schedule.id, schedule.verified_paid_amount, schedule.remaining_amount, schedule.status, schedule.paid_at]);
    }
    await client.query('COMMIT');
    await source.query('COMMIT');
    console.info(JSON.stringify(imported));
    console.info('Akun lokal menggunakan password demo dari SEED_DEMO_PASSWORD.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    await source.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await Promise.all([source.end(), target.end()]);
  }
}

main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
