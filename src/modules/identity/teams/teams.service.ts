// Lokasi: src/modules/identity/teams/teams.service.ts
// Level Topologis: L2 (Service Layer untuk Modul C — Team Management)
// Dependency: Mengimpor L0 & L1 (profiles)

import 'server-only';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { AuditSink } from '@/modules/shared/audit/audit.sink';
import type {
  AuthenticatedUserContext,
  SystemRole,
  TeamMemberRole,
} from '@/types/database.types';
import type { z } from 'zod';
import type { assignTeamMemberSchema, createOrUpdateTeamSchema } from './teams.schemas';
export { mapActiveTeamMemberships } from './teams.read-model';

export interface TeamsManagementData {
  teams: Array<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    is_active: boolean;
    created_at: string;
  }>;
  memberships: Array<{
    id: string;
    team_id: string;
    profile_id: string;
    membership_role: TeamMemberRole;
    is_active: boolean;
    joined_at: string;
    left_at: string | null;
    notes: string | null;
    created_at: string;
  }>;
  profiles: Array<{
    id: string;
    full_name: string;
    email: string;
    phone: string;
    system_role: SystemRole;
    is_active: boolean;
  }>;
}

export const TeamsService = {
  async getManagementData(actor: AuthenticatedUserContext): Promise<TeamsManagementData> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const [teams, memberships, profiles] = await Promise.all([
          db.query<TeamsManagementData['teams'][number]>(
            `SELECT id, code, name, description, is_active, created_at
             FROM public.teams
             ORDER BY code ASC`
          ),
          db.query<TeamsManagementData['memberships'][number]>(
            `SELECT id, team_id, profile_id, membership_role, is_active,
                    joined_at, left_at, notes, created_at
             FROM public.team_memberships
             ORDER BY joined_at DESC`
          ),
          db.query<TeamsManagementData['profiles'][number]>(
            `SELECT id, full_name, email, phone, system_role, is_active
             FROM public.profiles
             ORDER BY full_name ASC`
          ),
        ]);

        return {
          teams: teams.rows,
          memberships: memberships.rows,
          profiles: profiles.rows,
        };
      } catch (error) {
        throw translateDatabaseOrRpcError(error);
      }
    });
  },

  async createTeam(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createOrUpdateTeamSchema>
  ) {
    let data: Record<string, unknown> & { id: string; name: string };
    try {
      data = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<Record<string, unknown> & { id: string; name: string }>(
          `INSERT INTO public.teams (code, name, description, is_active, created_by)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING *`,
          [input.code, input.name, input.description ?? null, input.isActive, actor.userId]
        );
        const row = result.rows[0];
        if (!row) throw new Error('INSERT_RETURNED_NO_ROW');
        return row;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'TEAM_CREATED',
      entityTable: 'teams',
      entityId: data.id,
      newValues: data,
      reason: `Pembuatan tim penjualan ${data.name}`,
    });

    return data;
  },

  /**
   * Menempatkan atau memindahkan Supervisor / Sales ke dalam Tim dengan menjaga histori
   * keanggotaan masa lalu (team_memberships.left_at) dan memvalidasi CST-01 & CST-02.
   */
  async assignMemberToTeam(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof assignTeamMemberSchema>
  ) {
    let membership: Record<string, unknown> & { id: string };
    try {
      membership = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const teamResult = await db.query<{ id: string; name: string; is_active: boolean }>(
          `SELECT id, name, is_active FROM public.teams WHERE id = $1`,
          [input.teamId]
        );
        const team = teamResult.rows[0];
        if (!team || !team.is_active) {
          throw new AppError({
            message: 'Tim penjualan tujuan tidak ditemukan atau berstatus nonaktif.',
            category: 'BUSINESS_RULE_ERROR',
            code: 'INVALID_TARGET_TEAM',
            statusCode: 422,
          });
        }

        const profileResult = await db.query<{
          id: string;
          full_name: string;
          system_role: string;
          is_active: boolean;
        }>(
          `SELECT id, full_name, system_role, is_active
           FROM public.profiles
           WHERE id = $1`,
          [input.profileId]
        );
        const profile = profileResult.rows[0];
        if (!profile || !profile.is_active) {
          throw new AppError({
            message: 'Staf tidak ditemukan atau berstatus tidak aktif.',
            category: 'BUSINESS_RULE_ERROR',
            code: 'INVALID_STAFF_PROFILE',
            statusCode: 422,
          });
        }

        if (
          (input.membershipRole === 'TEAM_SUPERVISOR' && profile.system_role !== 'SUPERVISOR') ||
          (input.membershipRole === 'TEAM_SALES' && profile.system_role !== 'SALES')
        ) {
          throw new AppError({
            message: `Staf dengan role sistem [${profile.system_role}] tidak dapat ditugaskan sebagai [${input.membershipRole}].`,
            category: 'BUSINESS_RULE_ERROR',
            code: 'ROLE_MEMBERSHIP_MISMATCH',
            statusCode: 422,
          });
        }

        if (input.membershipRole === 'TEAM_SUPERVISOR') {
          await db.query(
            `UPDATE public.team_memberships
             SET is_active = false,
                 left_at = CURRENT_TIMESTAMP,
                 notes = $2
             WHERE team_id = $1
               AND membership_role = 'TEAM_SUPERVISOR'
               AND is_active = true`,
            [input.teamId, `Digantikan oleh Supervisor baru (${profile.full_name}): ${input.notes}`]
          );
        }

        await db.query(
          `UPDATE public.team_memberships
           SET is_active = false,
               left_at = CURRENT_TIMESTAMP,
               notes = $2
           WHERE profile_id = $1 AND is_active = true`,
          [input.profileId, `Dipindahkan ke tim ${team.name}: ${input.notes}`]
        );

        const result = await db.query<Record<string, unknown> & { id: string }>(
          `INSERT INTO public.team_memberships
             (team_id, profile_id, membership_role, is_active, assigned_by, notes)
           VALUES ($1, $2, $3, true, $4, $5)
           RETURNING *`,
          [input.teamId, input.profileId, input.membershipRole, actor.userId, input.notes]
        );
        const row = result.rows[0];
        if (!row) throw new Error('INSERT_RETURNED_NO_ROW');
        return row;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    await AuditSink.record({
      actorUserId: actor.userId,
      actorRole: actor.systemRole,
      actionType: 'TEAM_MEMBER_ASSIGNED',
      entityTable: 'team_memberships',
      entityId: membership.id,
      newValues: membership,
      reason: input.notes,
    });

    return membership;
  },
};
