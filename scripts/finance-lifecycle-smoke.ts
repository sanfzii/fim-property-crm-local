import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';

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

async function withUser<T>(
  pool: Pool,
  userId: string,
  work: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  loadEnvFiles();
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  const runtimeUrl = process.env.DATABASE_URL;
  assert(adminUrl, 'DATABASE_ADMIN_URL wajib diisi untuk smoke lifecycle finance.');
  assert(runtimeUrl, 'DATABASE_URL wajib diisi untuk smoke lifecycle finance.');

  const adminPool = new Pool({ connectionString: adminUrl, max: 2 });
  const runtimePool = new Pool({ connectionString: runtimeUrl, max: 2 });
  const ids = {
    projectA: randomUUID(),
    projectB: randomUUID(),
    typeA: randomUUID(),
    typeB: randomUUID(),
    units: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
    leads: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
    bookings: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
    deals: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
  };
  let adminId = '';
  let supervisorId = '';
  let salesId = '';
  let teamId = '';
  let developerId = '';
  let originalSettings: Record<string, number | string> | null = null;

  try {
    const staff = await adminPool.query<{
      admin_id: string;
      supervisor_id: string;
      sales_id: string;
      team_id: string;
      developer_id: string;
    }>(
      `SELECT
         (SELECT id FROM public.profiles WHERE system_role = 'ADMIN' AND is_active ORDER BY id LIMIT 1) AS admin_id,
         (SELECT tm.profile_id FROM public.team_memberships tm JOIN public.profiles p ON p.id = tm.profile_id
          WHERE tm.membership_role = 'TEAM_SUPERVISOR' AND tm.is_active AND p.system_role = 'SUPERVISOR' AND p.is_active
          ORDER BY tm.joined_at, tm.profile_id LIMIT 1) AS supervisor_id,
         (SELECT tm.profile_id FROM public.team_memberships tm JOIN public.profiles p ON p.id = tm.profile_id
          WHERE tm.membership_role = 'TEAM_SALES' AND tm.is_active AND p.system_role = 'SALES' AND p.is_active
          ORDER BY tm.joined_at, tm.profile_id LIMIT 1) AS sales_id,
         (SELECT team_id FROM public.team_memberships
          WHERE membership_role = 'TEAM_SUPERVISOR' AND is_active ORDER BY joined_at, team_id LIMIT 1) AS team_id,
         (SELECT id FROM public.developers WHERE is_active ORDER BY id LIMIT 1) AS developer_id`
    );
    const staffRow = staff.rows[0];
    assert(staffRow?.admin_id && staffRow.supervisor_id && staffRow.sales_id && staffRow.team_id && staffRow.developer_id,
      'Seed minimal Admin, Supervisor, Sales, team, dan developer belum tersedia.');
    ({ admin_id: adminId, supervisor_id: supervisorId, sales_id: salesId, team_id: teamId, developer_id: developerId } = staffRow);

    const settings = await adminPool.query<Record<string, number | string>>(
      `SELECT sales_split_rate, supervisor_split_rate, sales_base_salary, supervisor_base_salary
       FROM public.finance_settings WHERE id = TRUE`
    );
    originalSettings = settings.rows[0] ?? null;
    assert(originalSettings, 'Finance settings singleton belum tersedia.');

    await adminPool.query(
      `INSERT INTO public.property_projects
         (id, developer_id, code, name, province, city, district, address, status, created_by, developer_commission_rate)
       VALUES ($1, $3, $4, $5, 'DKI Jakarta', 'Jakarta Selatan', 'Cilandak', 'Finance smoke A', 'ACTIVE_SELLING', $2, 5),
              ($6, $3, $7, $8, 'DKI Jakarta', 'Jakarta Selatan', 'Cilandak', 'Finance smoke B', 'ACTIVE_SELLING', $2, NULL)`,
      [ids.projectA, adminId, developerId, `SMK-A-${ids.projectA.slice(0, 8)}`, 'Finance Smoke A', ids.projectB,
        `SMK-B-${ids.projectB.slice(0, 8)}`, 'Finance Smoke B']
    );
    await adminPool.query(
      `INSERT INTO public.property_types
         (id, project_id, code, name, standard_land_area, standard_building_area)
       VALUES ($1, $2, 'SMK-TYPE-A', 'Finance Smoke Type A', 72, 36),
              ($3, $4, 'SMK-TYPE-B', 'Finance Smoke Type B', 72, 36)`,
      [ids.typeA, ids.projectA, ids.typeB, ids.projectB]
    );
    await adminPool.query(
      `INSERT INTO public.units
         (id, project_id, property_type_id, unit_code, block_number, land_area, building_area, catalog_price, status)
       VALUES ($1, $5, $7, 'SMK-A-01', 'SMK', 72, 36, 500000000, 'AVAILABLE'),
              ($2, $5, $7, 'SMK-A-02', 'SMK', 72, 36, 500000000, 'AVAILABLE'),
              ($3, $5, $7, 'SMK-A-03', 'SMK', 72, 36, 500000000, 'AVAILABLE'),
              ($4, $6, $8, 'SMK-B-01', 'SMK', 72, 36, 500000000, 'AVAILABLE')`,
      [...ids.units, ids.projectA, ids.projectB, ids.typeA, ids.typeB]
    );

    for (let index = 0; index < ids.deals.length; index += 1) {
      const projectId = index === 3 ? ids.projectB : ids.projectA;
      const typeId = index === 3 ? ids.typeB : ids.typeA;
      await adminPool.query(
        `INSERT INTO public.leads
           (id, full_name, phone, lead_source, assigned_sales_id, team_id, budget_amount,
            preferred_project_id, preferred_property_type_id, created_by)
         VALUES ($1, $2, $3, 'OTHER', $4, $5, 500000000, $6, $7, $8)`,
        [ids.leads[index]!, `Finance Smoke Lead ${index + 1}`, `0899${ids.leads[index]!.replaceAll('-', '').slice(0, 8)}`,
          salesId, teamId, projectId, typeId, adminId]
      );
      await adminPool.query(
        `INSERT INTO public.bookings
           (id, reference_number, lead_id, unit_id, origin_sales_id, current_sales_id, team_id, payment_method,
            catalog_price_snapshot, agreed_final_price, booking_fee_amount, agreed_dp_total_amount, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, $5, $6, 'CASH_KERAS', 500000000, 500000000, 1000000, 0, 'ACTIVE', now() + interval '30 days')`,
        [ids.bookings[index]!, `SMK-BK-${ids.bookings[index]!.slice(0, 8)}`, ids.leads[index]!, ids.units[index]!, salesId, teamId]
      );
      await adminPool.query(
        `INSERT INTO public.deals
           (id, reference_number, booking_id, lead_id, unit_id, origin_sales_id, current_sales_id, team_id,
            payment_method, final_deal_value, sales_outcome_status)
         VALUES ($1, $2, $3, $4, $5, $6, $6, $7, 'CASH_KERAS', 500000000, 'IN_PROGRESS')`,
        [ids.deals[index]!, `SMK-DL-${ids.deals[index]!.slice(0, 8)}`, ids.bookings[index]!, ids.leads[index]!, ids.units[index]!, salesId, teamId]
      );
    }

    await withUser(adminPool, adminId, async (db) => {
      await db.query(`UPDATE public.finance_settings SET sales_split_rate = 70, supervisor_split_rate = 15 WHERE id = TRUE`);
      await db.query(`UPDATE public.deals SET sales_outcome_status = 'CLOSED_WON', sales_closed_won_at = now() WHERE id = $1`, [ids.deals[0]!]);
      await db.query(`UPDATE public.finance_settings SET sales_split_rate = 70, supervisor_split_rate = 10 WHERE id = TRUE`);
      await db.query(`UPDATE public.property_projects SET developer_commission_rate = 10 WHERE id = $1`, [ids.projectA]);
      await db.query(`UPDATE public.deals SET sales_outcome_status = 'CLOSED_WON', sales_closed_won_at = now() WHERE id = $1`, [ids.deals[1]!]);
      await db.query(`UPDATE public.property_projects SET developer_commission_rate = 3 WHERE id = $1`, [ids.projectA]);
      await db.query(`UPDATE public.deals SET sales_outcome_status = 'CLOSED_WON', sales_closed_won_at = now() WHERE id = $1`, [ids.deals[2]!]);
      await db.query(`UPDATE public.deals SET sales_outcome_status = 'CLOSED_WON', sales_closed_won_at = now() WHERE id = $1`, [ids.deals[3]!]);
    });

    const snapshots = await adminPool.query<{
      id: string;
      commission_rate_snapshot: number | string | null;
      commission_total_snapshot: number | string | null;
      sales_split_rate_snapshot: number | string | null;
      supervisor_split_rate_snapshot: number | string | null;
      company_split_rate_snapshot: number | string | null;
      commission_supervisor_id: string | null;
      developer_commission_status: string | null;
    }>(
      `SELECT id, commission_rate_snapshot, commission_total_snapshot, sales_split_rate_snapshot,
              supervisor_split_rate_snapshot, company_split_rate_snapshot, commission_supervisor_id,
              developer_commission_status
       FROM public.deals WHERE id = ANY($1::uuid[])`,
      [ids.deals]
    );
    const byId = new Map(snapshots.rows.map((row) => [row.id, row]));
    const first = byId.get(ids.deals[0]!);
    const second = byId.get(ids.deals[1]!);
    const third = byId.get(ids.deals[2]!);
    const missing = byId.get(ids.deals[3]!);
    assert.equal(Number(first?.commission_rate_snapshot), 5);
    assert.equal(Number(first?.commission_total_snapshot), 25_000_000);
    assert.equal(Number(first?.sales_split_rate_snapshot), 70);
    assert.equal(Number(first?.supervisor_split_rate_snapshot), 15);
    assert.equal(Number(first?.company_split_rate_snapshot), 15);
    assert.equal(first?.commission_supervisor_id, supervisorId);
    assert.equal(Number(second?.commission_rate_snapshot), 10);
    assert.equal(Number(second?.supervisor_split_rate_snapshot), 10);
    assert.equal(Number(second?.company_split_rate_snapshot), 20);
    assert.equal(Number(third?.commission_rate_snapshot), 3);
    assert.equal(missing?.commission_rate_snapshot, null);
    assert.equal(missing?.developer_commission_status, 'BELUM DIKONFIGURASI');

    await withUser(adminPool, adminId, async (db) => {
      await db.query(`SELECT public.record_developer_commission_receipt($1, 10000000, CURRENT_DATE, 'Tahap pertama', NULL)`, [ids.deals[0]]);
      await db.query(`SELECT public.record_developer_commission_receipt($1, 15000000, CURRENT_DATE, 'Pelunasan', NULL)`, [ids.deals[0]]);
    });
    try {
      await withUser(adminPool, adminId, (db) =>
        db.query(`SELECT public.record_developer_commission_receipt($1, 1, CURRENT_DATE, 'Over', NULL)`, [ids.deals[0]])
      );
      assert.fail('Penerimaan komisi melebihi total seharusnya ditolak.');
    } catch (error) {
      assert.match(error instanceof Error ? error.message : String(error), /melebihi total komisi/i);
    }
    const receiptState = await adminPool.query<{ received: number | string; status: string }>(
      `SELECT commission_received_amount AS received, developer_commission_status AS status
       FROM public.deals WHERE id = $1`,
      [ids.deals[0]]
    );
    assert.equal(Number(receiptState.rows[0]?.received), 25_000_000);
    assert.equal(receiptState.rows[0]?.status, 'SUDAH DITERIMA');

    await withUser(runtimePool, supervisorId, async (db) => {
      const salary = await db.query(`SELECT sales_base_salary FROM public.finance_settings`);
      assert.equal(salary.rowCount, 0, 'Supervisor tidak boleh membaca konfigurasi gaji.');
      const visibleDeals = await db.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM public.deals WHERE id = ANY($1::uuid[]) AND sales_outcome_status = 'CLOSED_WON'`,
        [ids.deals]
      );
      assert.equal(Number(visibleDeals.rows[0]?.count), 4);
    });
    try {
      await withUser(runtimePool, supervisorId, (db) =>
        db.query(`SELECT public.record_developer_commission_receipt($1, 1, CURRENT_DATE, 'Denied', NULL)`, [ids.deals[1]])
      );
      assert.fail('Supervisor seharusnya tidak dapat mencatat penerimaan komisi.');
    } catch (error) {
      assert.match(error instanceof Error ? error.message : String(error), /Hanya Admin/i);
    }

    console.info('Finance lifecycle smoke passed: rates 3/5/10, split 70/15/15 + 70/10/20, snapshot, receipt, RLS.');
  } finally {
    try {
      if (originalSettings) {
        await adminPool.query(
          `UPDATE public.finance_settings
           SET sales_split_rate = $1, supervisor_split_rate = $2,
               sales_base_salary = $3, supervisor_base_salary = $4 WHERE id = TRUE`,
          [originalSettings.sales_split_rate, originalSettings.supervisor_split_rate,
            originalSettings.sales_base_salary, originalSettings.supervisor_base_salary]
        );
      }
      await adminPool.query(`DELETE FROM public.developer_commission_receipts WHERE deal_id = ANY($1::uuid[])`, [ids.deals]);
      await adminPool.query(`DELETE FROM public.project_commission_rate_histories WHERE project_id = ANY($1::uuid[])`, [[ids.projectA, ids.projectB]]);
      await adminPool.query(`DELETE FROM public.deals WHERE id = ANY($1::uuid[])`, [ids.deals]);
      await adminPool.query(`DELETE FROM public.bookings WHERE id = ANY($1::uuid[])`, [ids.bookings]);
      await adminPool.query(`DELETE FROM public.leads WHERE id = ANY($1::uuid[])`, [ids.leads]);
      await adminPool.query(`DELETE FROM public.units WHERE id = ANY($1::uuid[])`, [ids.units]);
      await adminPool.query(`DELETE FROM public.property_types WHERE id = ANY($1::uuid[])`, [[ids.typeA, ids.typeB]]);
      await adminPool.query(`DELETE FROM public.property_projects WHERE id = ANY($1::uuid[])`, [[ids.projectA, ids.projectB]]);
    } finally {
      await runtimePool.end();
      await adminPool.end();
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
