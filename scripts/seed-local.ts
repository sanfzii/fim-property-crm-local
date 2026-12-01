import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { hashPassword } from '../src/lib/auth/password';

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
      // Environment proses dapat dipakai tanpa file .env.
    }
  }
}

const IDS = {
  admin: 'a0000000-0000-4000-8000-000000000001',
  supervisor: 'a0000000-0000-4000-8000-000000000002',
  sales: 'a0000000-0000-4000-8000-000000000003',
  teamOne: 'a0000000-0000-4000-8000-000000000101',
  developer: 'a0000000-0000-4000-8000-000000000201',
  project: 'a0000000-0000-4000-8000-000000000301',
  propertyType: 'a0000000-0000-4000-8000-000000000401',
  unitOne: 'a0000000-0000-4000-8000-000000000501',
  unitTwo: 'a0000000-0000-4000-8000-000000000502',
} as const;

const STAFF = [
  {
    id: IDS.admin,
    email: process.env.DEMO_ADMIN_EMAIL ?? 'ichsan.admin@fimproperty.local',
    name: 'Ichsan Admin',
    phone: '081234567801',
    role: 'ADMIN',
  },
  {
    id: IDS.supervisor,
    email: process.env.DEMO_SUPERVISOR_EMAIL ?? 'muzayin.spv@fimproperty.local',
    name: 'Muzayin Supervisor',
    phone: '081234567802',
    role: 'SUPERVISOR',
  },
  {
    id: IDS.sales,
    email: process.env.DEMO_SALES_EMAIL ?? 'fariz.sales@fimproperty.local',
    name: 'Fariz Sales',
    phone: '081234567803',
    role: 'SALES',
  },
] as const;

async function main(): Promise<void> {
  loadEnvFiles();
  const connectionString = process.env.DATABASE_ADMIN_URL;
  if (!connectionString) {
    throw new Error('DATABASE_ADMIN_URL wajib diisi untuk menjalankan seeder lokal.');
  }

  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password) throw new Error('SEED_DEMO_PASSWORD wajib diisi di .env.local sebelum membuat akun demo.');
  if (password.length < 8) throw new Error('SEED_DEMO_PASSWORD minimal 8 karakter.');

  const pool = new Pool({ connectionString, max: 2 });
  try {
    const hashes = await Promise.all(STAFF.map(async (staff) => [staff, await hashPassword(password)] as const));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const [staff, encryptedPassword] of hashes) {
        await client.query(
          `INSERT INTO auth.users (id, email, encrypted_password, is_active, banned_until)
           VALUES ($1, $2, $3, true, NULL)
           ON CONFLICT (email) DO UPDATE
           SET encrypted_password = EXCLUDED.encrypted_password,
               is_active = true, banned_until = NULL, updated_at = CURRENT_TIMESTAMP`,
          [staff.id, staff.email, encryptedPassword]
        );
        await client.query(
          `INSERT INTO public.profiles (id, full_name, email, phone, system_role, is_active)
           VALUES ($1, $2, $3, $4, $5, true)
           ON CONFLICT (id) DO UPDATE
           SET full_name = EXCLUDED.full_name, email = EXCLUDED.email,
               phone = EXCLUDED.phone, system_role = EXCLUDED.system_role,
               is_active = true, updated_at = CURRENT_TIMESTAMP`,
          [staff.id, staff.name, staff.email, staff.phone, staff.role]
        );
      }

      await client.query(
        `INSERT INTO public.teams (id, code, name, description, is_active, created_by)
         VALUES ($1, 'TIM-01', 'Tim Penjualan Utama', 'Tim demo lokal', true, $2)
         ON CONFLICT (id) DO UPDATE
         SET name = EXCLUDED.name, description = EXCLUDED.description,
             is_active = true, updated_at = CURRENT_TIMESTAMP`,
        [IDS.teamOne, IDS.admin]
      );
      await client.query(
        `INSERT INTO public.team_memberships (team_id, profile_id, membership_role, is_active, left_at, assigned_by)
         VALUES ($1, $2, 'TEAM_SUPERVISOR', true, NULL, $3),
                ($1, $4, 'TEAM_SALES', true, NULL, $3)
         ON CONFLICT DO NOTHING`,
        [IDS.teamOne, IDS.supervisor, IDS.admin, IDS.sales]
      );

      await client.query(
        `INSERT INTO public.developers
           (id, code, name, address, pic_name, pic_phone, pic_email, is_active, created_by)
         VALUES ($1, 'FIM-DEV', 'FIM Property Developer', 'Jakarta', 'PIC FIM', '081234567899',
                 'pic@fimproperty.local', true, $2)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_active = true,
           updated_at = CURRENT_TIMESTAMP`,
        [IDS.developer, IDS.admin]
      );
      await client.query(
        `INSERT INTO public.property_projects
           (id, developer_id, code, name, province, city, district, address, status, created_by)
         VALUES ($1, $2, 'FIM-RESIDENCE', 'FIM Residence', 'DKI Jakarta', 'Jakarta Selatan',
                 'Cilandak', 'Jl. FIM Residence No. 1', 'ACTIVE_SELLING', $3)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = EXCLUDED.status,
           updated_at = CURRENT_TIMESTAMP`,
        [IDS.project, IDS.developer, IDS.admin]
      );
      await client.query(
        `INSERT INTO public.property_types
           (id, project_id, code, name, standard_land_area, standard_building_area,
            bedrooms, bathrooms, electricity_watt, is_active)
         VALUES ($1, $2, 'TYPE-36', 'Tipe 36', 72, 36, 2, 1, 1300, true)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_active = true,
           updated_at = CURRENT_TIMESTAMP`,
        [IDS.propertyType, IDS.project]
      );
      for (const [id, unitCode, block] of [
        [IDS.unitOne, 'A-01', 'A'] as const,
        [IDS.unitTwo, 'A-02', 'A'] as const,
      ]) {
        await client.query(
          `INSERT INTO public.units
             (id, project_id, property_type_id, unit_code, block_number,
              land_area, building_area, catalog_price, status)
           VALUES ($1, $2, $3, $4, $5, 72, 36, 750000000, 'AVAILABLE')
           ON CONFLICT (id) DO UPDATE SET unit_code = EXCLUDED.unit_code,
             status = 'AVAILABLE', current_holder_sales_id = NULL,
             current_holder_team_id = NULL, updated_at = CURRENT_TIMESTAMP`,
          [id, IDS.project, IDS.propertyType, unitCode, block]
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }

  console.info('Local seed selesai. Password demo berasal dari SEED_DEMO_PASSWORD.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
