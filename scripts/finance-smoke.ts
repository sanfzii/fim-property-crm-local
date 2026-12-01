import { readFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Pool } from 'pg';

function loadEnvFiles(): void {
  for (const fileName of ['.env.local', '.env']) {
    try {
      const content = readFileSync(path.resolve(process.cwd(), fileName), 'utf8');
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
      // Environment proses tetap dapat digunakan tanpa file env.
    }
  }
}

async function main(): Promise<void> {
  loadEnvFiles();
  const connectionString = process.env.DATABASE_ADMIN_URL;
  assert(connectionString, 'DATABASE_ADMIN_URL wajib diisi untuk smoke test finance.');

  const pool = new Pool({ connectionString, max: 2 });
  try {
    const requiredTables = [
      'finance_settings',
      'project_commission_rate_histories',
      'developer_commission_receipts',
      'deal_commission_backfill_audits',
    ];
    const tableResult = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public'
         AND table_name = ANY($1::text[])`,
      [requiredTables]
    );
    assert.deepEqual(
      tableResult.rows.map((row) => row.table_name).sort(),
      requiredTables.sort(),
      'Tabel finance belum lengkap.'
    );

    const requiredColumns = [
      'developer_commission_rate',
      'commission_rate_snapshot',
      'commission_total_snapshot',
      'sales_split_rate_snapshot',
      'supervisor_split_rate_snapshot',
      'company_split_rate_snapshot',
      'sales_commission_snapshot',
      'supervisor_commission_snapshot',
      'company_commission_snapshot',
      'commission_received_amount',
      'developer_commission_status',
    ];
    const columnResult = await pool.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE (table_schema = 'public' AND table_name = 'property_projects'
              AND column_name = 'developer_commission_rate')
          OR (table_schema = 'public' AND table_name = 'deals'
              AND column_name = ANY($1::text[]))`,
      [requiredColumns]
    );
    assert.equal(columnResult.rows.length, requiredColumns.length, 'Kolom snapshot finance belum lengkap.');

    const constraintResult = await pool.query<{ conname: string }>(
      `SELECT conname
       FROM pg_constraint
       WHERE conname = ANY($1::text[])`,
      [[
        'chk_property_projects_commission_rate',
        'chk_finance_split_rates',
        'chk_deals_commission_received',
        'chk_deals_developer_commission_status',
        'chk_developer_commission_receipts_amount',
      ]]
    );
    const receiptConstraintResult = await pool.query<{ conname: string; definition: string }>(
      `SELECT conname, pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
       WHERE conrelid = 'public.developer_commission_receipts'::regclass`
    );
    assert.deepEqual(
      constraintResult.rows.map((row) => row.conname).sort(),
      [
        'chk_deals_commission_received',
        'chk_deals_developer_commission_status',
        'chk_finance_split_rates',
        'chk_property_projects_commission_rate',
      ],
      'Constraint finance belum lengkap.'
    );
    assert(
      receiptConstraintResult.rows.some((row) =>
        /CHECK \(\(amount > \(0\)::numeric\)\)/.test(row.definition)
      ),
      'Constraint jumlah receipt harus positif belum tersedia.'
    );

    const functionResult = await pool.query<{ proname: string }>(
      `SELECT proname
       FROM pg_proc
       WHERE pronamespace = 'public'::regnamespace
         AND proname = ANY($1::text[])`,
      [[
        'snapshot_deal_commission',
        'record_developer_commission_receipt',
        'backfill_legacy_deal_commission',
      ]]
    );
    assert.equal(functionResult.rows.length, 3, 'RPC lifecycle komisi belum lengkap.');
  } finally {
    await pool.end();
  }

  console.info('Finance smoke test passed.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
