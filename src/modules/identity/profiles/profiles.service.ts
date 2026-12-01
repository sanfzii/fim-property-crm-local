// Lokasi: src/modules/identity/profiles/profiles.service.ts
// Service identity berbasis PostgreSQL lokal.

import 'server-only';

import { hashPassword } from '@/lib/auth/password';
import { getDbAdminPool, getDbPool } from '@/lib/db/pool';
import { withDatabaseUser, withSystemTransaction } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { AuditSink } from '@/modules/shared/audit/audit.sink';
import type {
  AuthenticatedUserContext,
  SystemRole,
  TeamMemberRole,
} from '@/types/database.types';
import type { z } from 'zod';
import type {
  createStaffUserSchema,
  updateOwnProfileSchema,
  updateStaffStatusOrRoleSchema,
} from './profiles.schemas';

export interface AdminUsersWorkspaceData {
  profiles: Array<{
    id: string;
    full_name: string;
    email: string;
    phone: string;
    system_role: SystemRole;
    is_active: boolean;
    created_at: string;
  }>;
  memberships: Array<{
    profile_id: string;
    team_id: string;
    membership_role: TeamMemberRole;
    is_active: boolean;
  }>;
  teams: Array<{ id: string; code: string; name: string }>;
  activeLeadOwners: Array<{ assigned_sales_id: string }>;
  activeBookingOwners: Array<{ current_sales_id: string }>;
}

export const ProfilesService = {
  async getOwnProfile(actor: AuthenticatedUserContext) {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const result = await db.query<{
        id: string;
        full_name: string;
        email: string;
        phone: string;
        system_role: SystemRole;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id, full_name, email, phone, system_role, is_active, created_at, updated_at
         FROM public.profiles WHERE id = $1`,
        [actor.userId]
      );
      return result.rows[0] ?? null;
    });
  },

  async getAdminWorkspace(actor: AuthenticatedUserContext): Promise<AdminUsersWorkspaceData> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [profiles, memberships, teams, activeLeadOwners, activeBookingOwners] =
          await Promise.all([
            db.query<AdminUsersWorkspaceData['profiles'][number]>(
              `SELECT id, full_name, email, phone, system_role, is_active, created_at
               FROM public.profiles
               ORDER BY created_at ASC`
            ),
            db.query<AdminUsersWorkspaceData['memberships'][number]>(
              `SELECT profile_id, team_id, membership_role, is_active
               FROM public.team_memberships
               WHERE is_active = true`
            ),
            db.query<AdminUsersWorkspaceData['teams'][number]>(
              `SELECT id, code, name FROM public.teams`
            ),
            db.query<AdminUsersWorkspaceData['activeLeadOwners'][number]>(
              `SELECT assigned_sales_id
               FROM public.leads
               WHERE pipeline_stage NOT IN ('CLOSED_WON', 'CLOSED_LOST')`
            ),
            db.query<AdminUsersWorkspaceData['activeBookingOwners'][number]>(
              `SELECT current_sales_id
               FROM public.bookings
               WHERE status IN ('PENDING_FEE', 'ACTIVE')`
            ),
          ]);

        return {
          profiles: profiles.rows,
          memberships: memberships.rows,
          teams: teams.rows,
          activeLeadOwners: activeLeadOwners.rows,
          activeBookingOwners: activeBookingOwners.rows,
        };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async listStaffDirectory(actor: AuthenticatedUserContext) {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const result = await db.query(
          `SELECT * FROM public.v_staff_directory ORDER BY full_name ASC`
        );
        return result.rows;
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async createStaffUser(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createStaffUserSchema>
  ) {
    const encryptedPassword = await hashPassword(input.initialPassword);
    let profile: Record<string, unknown> & {
      id: string;
      full_name: string;
      email: string;
      system_role: SystemRole;
      is_active: boolean;
    };

    try {
      profile = await withSystemTransaction(getDbAdminPool(), async (db) => {
        const authResult = await db.query<{ id: string }>(
          `INSERT INTO auth.users (email, encrypted_password, is_active)
           VALUES ($1, $2, true)
           RETURNING id`,
          [input.email, encryptedPassword]
        );
        const authUser = authResult.rows[0];
        if (!authUser) throw new Error('AUTH_USER_CREATION_FAILED');

        const profileResult = await db.query<
          Record<string, unknown> & {
            id: string;
            full_name: string;
            email: string;
            system_role: SystemRole;
            is_active: boolean;
          }
        >(
          `INSERT INTO public.profiles
             (id, full_name, email, phone, system_role, is_active)
           VALUES ($1, $2, $3, $4, $5, true)
           RETURNING *`,
          [authUser.id, input.fullName, input.email, input.phone, input.systemRole]
        );
        const createdProfile = profileResult.rows[0];
        if (!createdProfile) throw new Error('PROFILE_CREATION_FAILED');
        return createdProfile;
      });
    } catch (error) {
      const pgCode = (error as { code?: string }).code;
      if (pgCode === '23505') {
        throw new AppError({
          message: 'Email kerja tersebut sudah terdaftar. Gunakan email lain atau periksa daftar staf.',
          category: 'CONFLICT_ERROR',
          code: 'DUPLICATE_STAFF_EMAIL',
          statusCode: 409,
        });
      }
      throw translateDatabaseOrRpcError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'STAFF_USER_CREATED',
      entityTable: 'profiles',
      entityId: profile.id,
      newValues: {
        full_name: profile.full_name,
        email: profile.email,
        system_role: profile.system_role,
        is_active: profile.is_active,
      },
      reason: 'Pembuatan akun staf internal baru oleh Admin.',
    });

    return profile;
  },

  async updateStaffStatusOrRole(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof updateStaffStatusOrRoleSchema>
  ) {
    if (input.profileId === actor.userId && input.isActive === false) {
      throw new AppError({
        message: 'Anda tidak dapat menonaktifkan akun Admin Anda sendiri yang sedang digunakan.',
        category: 'BUSINESS_RULE_ERROR',
        code: 'SELF_DEACTIVATION_BLOCKED',
        statusCode: 422,
      });
    }

    let updated: Record<string, unknown> & {
      id: string;
      full_name: string;
      system_role: SystemRole;
      is_active: boolean;
    };

    try {
      updated = await withDatabaseUser(getDbAdminPool(), actor.userId, async (db) => {
        const existingResult = await db.query<{
          id: string;
          full_name: string;
          email: string;
          phone: string;
          system_role: SystemRole;
          is_active: boolean;
        }>(
          `SELECT id, full_name, email, phone, system_role, is_active
           FROM public.profiles WHERE id = $1`,
          [input.profileId]
        );
        const existing = existingResult.rows[0];
        if (!existing) {
          throw new AppError({
            message: 'Profil staf tidak ditemukan.',
            category: 'NOT_FOUND_ERROR',
            code: 'STAFF_PROFILE_NOT_FOUND',
            statusCode: 404,
          });
        }

        if (
          input.profileId === actor.userId &&
          input.systemRole &&
          input.systemRole !== existing.system_role
        ) {
          throw new AppError({
            message: 'Anda tidak dapat mengubah role akun Admin Anda sendiri yang sedang aktif.',
            category: 'BUSINESS_RULE_ERROR',
            code: 'SELF_ROLE_CHANGE_BLOCKED',
            statusCode: 422,
          });
        }

        if (input.isActive === false && existing.is_active === true) {
          const activeLeads = await db.query<{ count: string }>(
            `SELECT count(*)::text AS count
             FROM public.leads
             WHERE assigned_sales_id = $1
               AND pipeline_stage NOT IN ('CLOSED_WON', 'CLOSED_LOST')`,
            [input.profileId]
          );
          if (Number(activeLeads.rows[0]?.count ?? 0) > 0) {
            throw new AppError({
              message: `Staf ini masih memegang ${activeLeads.rows[0]?.count} Lead aktif. Pindahkan (reassign) seluruh Lead aktifnya terlebih dahulu sebelum menonaktifkan akun.`,
              category: 'BUSINESS_RULE_ERROR',
              code: 'ACTIVE_LEADS_MUST_BE_REASSIGNED_FIRST',
              statusCode: 422,
            });
          }

          const activeBookings = await db.query<{ count: string }>(
            `SELECT count(*)::text AS count
             FROM public.bookings
             WHERE current_sales_id = $1
               AND status IN ('PENDING_FEE', 'ACTIVE')`,
            [input.profileId]
          );
          if (Number(activeBookings.rows[0]?.count ?? 0) > 0) {
            throw new AppError({
              message: `Staf ini masih menangani ${activeBookings.rows[0]?.count} transaksi Booking aktif. Alihkan kepemilikan Lead/Booking terkait terlebih dahulu sebelum menonaktifkan akun.`,
              category: 'BUSINESS_RULE_ERROR',
              code: 'ACTIVE_BOOKINGS_MUST_BE_REASSIGNED_FIRST',
              statusCode: 422,
            });
          }
        }

        const nextIsActive = input.isActive ?? existing.is_active;
        const profileResult = await db.query<
          Record<string, unknown> & {
            id: string;
            full_name: string;
            system_role: SystemRole;
            is_active: boolean;
          }
        >(
          `UPDATE public.profiles
           SET full_name = $2,
               phone = $3,
               system_role = $4,
               is_active = $5,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING *`,
          [
            input.profileId,
            input.fullName ?? existing.full_name,
            input.phone ?? existing.phone,
            input.systemRole ?? existing.system_role,
            nextIsActive,
          ]
        );
        const nextProfile = profileResult.rows[0];
        if (!nextProfile) throw new Error('PROFILE_UPDATE_FAILED');

        await db.query(
          `UPDATE auth.users
           SET is_active = $2,
               banned_until = CASE WHEN $2 THEN NULL ELSE CURRENT_TIMESTAMP + interval '100 years' END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [input.profileId, nextIsActive]
        );
        return nextProfile;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'STAFF_PROFILE_UPDATED',
      entityTable: 'profiles',
      entityId: updated.id,
      newValues: {
        full_name: updated.full_name,
        system_role: updated.system_role,
        is_active: updated.is_active,
      },
      reason: input.reason,
    });

    return updated;
  },

  async updateOwnProfile(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof updateOwnProfileSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query(
          `UPDATE public.profiles
           SET full_name = $2, phone = $3, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING id, full_name, email, phone, system_role, is_active`,
          [actor.userId, input.fullName, input.phone]
        );
        const profile = result.rows[0];
        if (!profile) throw new Error('PROFILE_UPDATE_FAILED');
        return profile;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },
};
