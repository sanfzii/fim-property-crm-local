// Lokasi: src/modules/catalog/catalog.service.ts
// Level Topologis: L1-L4 (Service Layer untuk Modul D, E, F, dan G-Core)

import 'server-only';
import type { QueryResultRow } from 'pg';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { requireAuthContext } from '@/lib/auth/server';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { AuditSink } from '@/modules/shared/audit/audit.sink';
import type {
  AuthenticatedUserContext,
  ProjectStatus,
  PromoType,
  UnitStatus,
} from '@/types/database.types';
import type { z } from 'zod';
import type {
  createDeveloperSchema,
  createProjectSchema,
  createPromotionSchema,
  createPropertyTypeSchema,
  createUnitSchema,
} from './catalog.schemas';
import {
  mapUnitCatalogRows,
  type RawUnitCatalogViewRow,
  type UnitCatalogDto,
  type UnitHolderPrivacyInfo,
} from './catalog.read-model';

async function insertAsUser<T extends QueryResultRow>(
  actor: AuthenticatedUserContext,
  text: string,
  values: unknown[]
): Promise<T> {
  try {
    return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const result = await db.query<T>(text, values);
      const row = result.rows[0];
      if (!row) {
        throw new Error('INSERT_RETURNED_NO_ROW');
      }
      return row;
    });
  } catch (error) {
    throw translateDatabaseOrRpcError(error);
  }
}

export {
  mapUnitCatalogRows,
  type RawUnitCatalogViewRow,
  type UnitCatalogDto,
  type UnitHolderPrivacyInfo,
} from './catalog.read-model';

export interface CatalogWorkspaceData {
  developers: Array<{
    id: string;
    code: string;
    name: string;
    address: string;
    picName: string;
    picPhone: string;
    picEmail: string | null;
    policyNotes: string | null;
    isActive: boolean;
  }>;
  projects: Array<{
    id: string;
    developerId: string;
    developerName: string;
    code: string;
    name: string;
    province: string;
    city: string;
    district: string;
    address: string;
    facilities: string | null;
    status: ProjectStatus;
  }>;
  propertyTypes: Array<{
    id: string;
    projectId: string;
    projectName: string;
    code: string;
    name: string;
    standardLandArea: number;
    standardBuildingArea: number;
    bedrooms: number;
    bathrooms: number;
    electricityWatt: number;
    specifications: string | null;
    isActive: boolean;
  }>;
  promotions: Array<{
    id: string;
    projectId: string;
    projectName: string;
    propertyTypeId: string | null;
    propertyTypeName: string | null;
    code: string;
    name: string;
    description: string;
    promoType: PromoType;
    discountValue: number;
    bonusDescription: string | null;
    startDate: string;
    endDate: string;
    isActive: boolean;
  }>;
  priceHistories: Array<{
    id: string;
    unitId: string;
    unitCode: string;
    projectName: string;
    oldPrice: number;
    newPrice: number;
    deltaAmount: number;
    reason: string;
    changedByLabel: string;
    changedAt: string;
  }>;
}

/**
 * Fungsi murni pemformatan privasi pemegang unit sesuai OQ-05 & DESIGN.md Bagian 6.2:
 * - Jika unit berstatus 'AVAILABLE', seluruh informasi pemegang unit bernilai null.
 * - Jika unit berstatus 'HELD', 'BOOKED', atau 'SOLD', hanya mengekspos Nama Depan Sales
 *   dan Kode Tim (contoh: "Fariz • TIM-01") tanpa membocorkan nama lengkap staf, email, atau nomor HP.
 */
export function formatUnitHolderPrivacy(params: {
  status: UnitStatus;
  holderFullName?: string | null;
  holderTeamCode?: string | null;
}): UnitHolderPrivacyInfo {
  if (params.status === 'AVAILABLE') {
    return {
      currentHolderSalesFirstName: null,
      currentHolderTeamCode: null,
      currentHolderDisplayLabel: null,
    };
  }

  const trimmedName = (params.holderFullName ?? '').trim();
  const firstName = trimmedName.length > 0 ? (trimmedName.split(/\s+/)[0] ?? null) : null;
  const normalizedTeamCode = (params.holderTeamCode ?? '').trim().toUpperCase() || null;

  let displayLabel: string | null = null;
  if (firstName && normalizedTeamCode) {
    displayLabel = `${firstName} • ${normalizedTeamCode}`;
  } else if (firstName) {
    displayLabel = firstName;
  } else if (normalizedTeamCode) {
    displayLabel = normalizedTeamCode;
  }

  return {
    currentHolderSalesFirstName: firstName,
    currentHolderTeamCode: normalizedTeamCode,
    currentHolderDisplayLabel: displayLabel,
  };
}

export const CatalogService = {
  formatUnitHolderPrivacy,

  async listUnitCatalog(filters?: {
    projectId?: string;
    propertyTypeId?: string;
    status?: UnitStatus;
  }): Promise<UnitCatalogDto[]> {
    const actor = await requireAuthContext(['ADMIN', 'SUPERVISOR', 'SALES']);
    const values: string[] = [];
    const where: string[] = [];

    if (filters?.projectId) {
      values.push(filters.projectId);
      where.push(`v.project_id = $${values.length}`);
    }
    if (filters?.propertyTypeId) {
      values.push(filters.propertyTypeId);
      where.push(`v.property_type_id = $${values.length}`);
    }
    if (filters?.status) {
      values.push(filters.status);
      where.push(`v.status = $${values.length}::public.unit_status_enum`);
    }

    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const result = await db.query<RawUnitCatalogViewRow>(
          `SELECT v.id, v.project_id, v.project_code, v.project_name, v.project_city,
                  v.developer_id, v.developer_name, v.property_type_id,
                  v.property_type_code, v.property_type_name, v.unit_code,
                  v.block_number, v.land_area, v.building_area, v.catalog_price,
                  v.orientation, v.is_hook, v.status, v.current_holder_sales_id,
                  v.current_holder_sales_name, v.current_holder_team_id,
                  v.current_holder_team_name, t.code AS current_holder_team_code,
                  v.status_updated_at
           FROM public.v_unit_catalog AS v
           LEFT JOIN public.teams AS t ON t.id = v.current_holder_team_id
           ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
           ORDER BY v.project_name ASC, v.unit_code ASC`,
          values
        );

        return mapUnitCatalogRows(result.rows);
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async getWorkspaceData(): Promise<CatalogWorkspaceData> {
    const actor = await requireAuthContext(['ADMIN', 'SUPERVISOR', 'SALES']);

    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [developers, projects, propertyTypes, promotions, priceHistories] =
          await Promise.all([
            db.query<{
              id: string;
              code: string;
              name: string;
              address: string;
              pic_name: string;
              pic_phone: string;
              pic_email: string | null;
              policy_notes: string | null;
              is_active: boolean;
            }>(
              `SELECT id, code, name, address, pic_name, pic_phone, pic_email,
                      policy_notes, is_active
               FROM public.developers
               ORDER BY code ASC`
            ),
            db.query<{
              id: string;
              developer_id: string;
              developer_name: string;
              code: string;
              name: string;
              province: string;
              city: string;
              district: string;
              address: string;
              facilities: string | null;
              status: string;
            }>(
              `SELECT p.id, p.developer_id, d.name AS developer_name, p.code,
                      p.name, p.province, p.city, p.district, p.address,
                      p.facilities, p.status
               FROM public.property_projects AS p
               INNER JOIN public.developers AS d ON d.id = p.developer_id
               ORDER BY p.code ASC`
            ),
            db.query<{
              id: string;
              project_id: string;
              project_name: string;
              code: string;
              name: string;
              standard_land_area: number | string;
              standard_building_area: number | string;
              bedrooms: number | string;
              bathrooms: number | string;
              electricity_watt: number | string;
              specifications: string | null;
              is_active: boolean;
            }>(
              `SELECT t.id, t.project_id, p.name AS project_name, t.code,
                      t.name, t.standard_land_area, t.standard_building_area,
                      t.bedrooms, t.bathrooms, t.electricity_watt,
                      t.specifications, t.is_active
               FROM public.property_types AS t
               INNER JOIN public.property_projects AS p ON p.id = t.project_id
               ORDER BY t.code ASC`
            ),
            db.query<{
              id: string;
              project_id: string;
              project_name: string;
              property_type_id: string | null;
              property_type_name: string | null;
              code: string;
              name: string;
              description: string;
              promo_type: string;
              discount_value: number | string;
              bonus_description: string | null;
              start_date: string;
              end_date: string;
              is_active: boolean;
            }>(
              `SELECT pr.id, pr.project_id, p.name AS project_name,
                      pr.property_type_id, t.name AS property_type_name,
                      pr.code, pr.name, pr.description, pr.promo_type,
                      pr.discount_value, pr.bonus_description, pr.start_date,
                      pr.end_date, pr.is_active
               FROM public.promotions AS pr
               INNER JOIN public.property_projects AS p ON p.id = pr.project_id
               LEFT JOIN public.property_types AS t ON t.id = pr.property_type_id
               ORDER BY pr.start_date DESC`
            ),
            db.query<{
              id: string;
              unit_id: string;
              unit_code: string;
              project_name: string;
              old_price: number | string;
              new_price: number | string;
              reason: string;
              changed_by_label: string | null;
              changed_at: string;
            }>(
              `SELECT h.id, h.unit_id, u.unit_code, p.name AS project_name,
                      h.old_price, h.new_price, h.reason,
                      CASE WHEN pr.id IS NULL THEN NULL
                           ELSE split_part(pr.full_name, ' ', 1) || ' (' || pr.system_role::text || ')'
                      END AS changed_by_label,
                      h.changed_at
               FROM public.unit_price_histories AS h
               INNER JOIN public.units AS u ON u.id = h.unit_id
               INNER JOIN public.property_projects AS p ON p.id = u.project_id
               LEFT JOIN public.profiles AS pr ON pr.id = h.changed_by
               ORDER BY h.changed_at DESC`
            ),
          ]);

        return {
          developers: developers.rows.map((row) => ({
            id: row.id,
            code: row.code,
            name: row.name,
            address: row.address,
            picName: row.pic_name,
            picPhone: row.pic_phone,
            picEmail: row.pic_email,
            policyNotes: row.policy_notes,
            isActive: row.is_active,
          })),
          projects: projects.rows.map((row) => ({
            id: row.id,
            developerId: row.developer_id,
            developerName: row.developer_name,
            code: row.code,
            name: row.name,
            province: row.province,
            city: row.city,
            district: row.district,
            address: row.address,
            facilities: row.facilities,
            status: row.status as ProjectStatus,
          })),
          propertyTypes: propertyTypes.rows.map((row) => ({
            id: row.id,
            projectId: row.project_id,
            projectName: row.project_name,
            code: row.code,
            name: row.name,
            standardLandArea: Number(row.standard_land_area),
            standardBuildingArea: Number(row.standard_building_area),
            bedrooms: Number(row.bedrooms),
            bathrooms: Number(row.bathrooms),
            electricityWatt: Number(row.electricity_watt),
            specifications: row.specifications,
            isActive: row.is_active,
          })),
          promotions: promotions.rows.map((row) => ({
            id: row.id,
            projectId: row.project_id,
            projectName: row.project_name,
            propertyTypeId: row.property_type_id,
            propertyTypeName: row.property_type_name,
            code: row.code,
            name: row.name,
            description: row.description,
            promoType: row.promo_type as PromoType,
            discountValue: Number(row.discount_value),
            bonusDescription: row.bonus_description,
            startDate: row.start_date,
            endDate: row.end_date,
            isActive: row.is_active,
          })),
          priceHistories: priceHistories.rows.map((row) => {
            const oldPrice = Number(row.old_price);
            const newPrice = Number(row.new_price);
            return {
              id: row.id,
              unitId: row.unit_id,
              unitCode: row.unit_code,
              projectName: row.project_name,
              oldPrice,
              newPrice,
              deltaAmount: newPrice - oldPrice,
              reason: row.reason,
              changedByLabel: row.changed_by_label ?? 'Admin FIM',
              changedAt: row.changed_at,
            };
          }),
        };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async createDeveloper(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createDeveloperSchema>
  ) {
    const data = await insertAsUser<Record<string, unknown> & { id: string; name: string }>(
      actor,
      `INSERT INTO public.developers
         (code, name, address, pic_name, pic_phone, pic_email, policy_notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        input.code,
        input.name,
        input.address,
        input.picName,
        input.picPhone,
        input.picEmail ?? null,
        input.policyNotes ?? null,
        actor.userId,
      ]
    );

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'DEVELOPER_CREATED',
      entityTable: 'developers',
      entityId: data.id,
      newValues: data,
    });

    return data;
  },

  async createProject(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createProjectSchema>
  ) {
    const data = await insertAsUser<Record<string, unknown> & { id: string; name: string }>(
      actor,
      `INSERT INTO public.property_projects
         (developer_id, code, name, province, city, district, address,
          facilities, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        input.developerId,
        input.code,
        input.name,
        input.province,
        input.city,
        input.district,
        input.address,
        input.facilities ?? null,
        input.status,
        actor.userId,
      ]
    );

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'PROJECT_CREATED',
      entityTable: 'property_projects',
      entityId: data.id,
      newValues: data,
    });

    return data;
  },

  async createPropertyType(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createPropertyTypeSchema>
  ) {
    const data = await insertAsUser<Record<string, unknown> & { id: string; name: string }>(
      actor,
      `INSERT INTO public.property_types
         (project_id, code, name, standard_land_area, standard_building_area,
          bedrooms, bathrooms, electricity_watt, specifications)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        input.projectId,
        input.code,
        input.name,
        input.standardLandArea,
        input.standardBuildingArea,
        input.bedrooms,
        input.bathrooms,
        input.electricityWatt,
        input.specifications ?? null,
      ]
    );

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'PROPERTY_TYPE_CREATED',
      entityTable: 'property_types',
      entityId: data.id,
      newValues: data,
    });

    return data;
  },

  async createUnit(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createUnitSchema>
  ) {
    const data = await insertAsUser<Record<string, unknown> & { id: string; unit_code: string }>(
      actor,
      `INSERT INTO public.units
         (project_id, property_type_id, unit_code, block_number, land_area,
          building_area, catalog_price, orientation, is_hook, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'AVAILABLE')
       RETURNING *`,
      [
        input.projectId,
        input.propertyTypeId,
        input.unitCode,
        input.blockNumber,
        input.landArea,
        input.buildingArea,
        input.catalogPrice,
        input.orientation ?? null,
        input.isHook,
      ]
    );

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'UNIT_CREATED',
      entityTable: 'units',
      entityId: data.id,
      newValues: data,
    });

    return data;
  },

  async createPromotion(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createPromotionSchema>
  ) {
    const data = await insertAsUser<Record<string, unknown> & { id: string; name: string }>(
      actor,
      `INSERT INTO public.promotions
         (project_id, property_type_id, code, name, description, promo_type,
          discount_value, bonus_description, start_date, end_date, is_active, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11)
       RETURNING *`,
      [
        input.projectId,
        input.propertyTypeId ?? null,
        input.code,
        input.name,
        input.description,
        input.promoType,
        input.promoType === 'FREE_BENEFIT' ? 0 : input.discountValue,
        input.bonusDescription ?? null,
        input.startDate,
        input.endDate,
        actor.userId,
      ]
    );

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'PROMOTION_CREATED',
      entityTable: 'promotions',
      entityId: data.id,
      newValues: data,
    });

    return data;
  },
};
