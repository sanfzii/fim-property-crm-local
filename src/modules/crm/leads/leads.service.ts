// Lokasi: src/modules/crm/leads/leads.service.ts
// Lead Management berbasis PostgreSQL lokal.

import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { assertResourceOwnership } from '@/modules/identity/auth/auth.guards';
import { ProspectScoringUseCase } from '@/modules/crm/scoring-usecase/scoring.usecase';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type {
  LeadListItemDto,
  LeadProjectOption,
  LeadPropertyTypeOption,
  LeadSalesOption,
  LeadTeamOption,
} from '@/components/leads/LeadsWorkspaceClient';
import type {
  LeadSource,
  LeadTemperature,
  PaymentMethod,
  PaymentReadiness,
  PipelineStage,
  PurchaseTimeline,
} from '@/types/database.types';
import type { z } from 'zod';
import type {
  createLeadSchema,
  deleteLeadSchema,
  updateLeadQualificationSchema,
} from '../crm.schemas';

export const LeadsService = {
  async getWorkspace(actor: AuthenticatedUserContext): Promise<{
    leads: LeadListItemDto[];
    projects: LeadProjectOption[];
    propertyTypes: LeadPropertyTypeOption[];
    teams: LeadTeamOption[];
    salesOptions: LeadSalesOption[];
  }> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const [leadRows, projectRows, propertyTypeRows, teamRows, staffRows] = await Promise.all([
        db.query<{
          id: string;
          full_name: string;
          phone: string;
          email: string | null;
          occupation: string | null;
          lead_source: string;
          assigned_sales_id: string;
          team_id: string;
          budget_amount: number | string;
          preferred_city: string | null;
          preferred_project_id: string | null;
          preferred_project_name: string | null;
          preferred_property_type_id: string | null;
          preferred_property_type_name: string | null;
          preferred_payment_method: string | null;
          purchase_timeline: string;
          payment_readiness: string;
          prospect_score: number | string;
          lead_temperature: string;
          pipeline_stage: string;
          lost_reason: string | null;
          last_interaction_at: string | null;
          updated_at: string;
          assigned_sales_name: string | null;
          team_code: string | null;
          team_name: string | null;
          active_team_code: string | null;
          active_team_name: string | null;
          overdue_tasks_count: string;
          has_booking: boolean;
        }>(
          `SELECT l.id, l.full_name, l.phone, l.email, l.occupation, l.lead_source,
                  l.assigned_sales_id, l.team_id, l.budget_amount, l.preferred_city,
                  l.preferred_project_id, pp.name AS preferred_project_name,
                  l.preferred_property_type_id, pt.name AS preferred_property_type_name,
                  l.preferred_payment_method, l.purchase_timeline, l.payment_readiness,
                  l.prospect_score, l.lead_temperature, l.pipeline_stage, l.lost_reason,
                  l.last_interaction_at, l.updated_at,
                  sd.full_name AS assigned_sales_name, t.code AS team_code,
                  t.name AS team_name, sd.active_team_code, sd.active_team_name,
                  COUNT(ft.id) FILTER (
                    WHERE ft.status = 'OVERDUE'
                       OR (ft.status = 'PENDING' AND ft.due_at < CURRENT_TIMESTAMP)
                  ) AS overdue_tasks_count
                  , EXISTS (
                    SELECT 1 FROM public.bookings b WHERE b.lead_id = l.id
                  ) AS has_booking
           FROM public.leads l
           LEFT JOIN public.property_projects pp ON pp.id = l.preferred_project_id
           LEFT JOIN public.property_types pt ON pt.id = l.preferred_property_type_id
           LEFT JOIN public.teams t ON t.id = l.team_id
           LEFT JOIN public.v_staff_directory sd ON sd.profile_id = l.assigned_sales_id
           LEFT JOIN public.follow_up_tasks ft ON ft.lead_id = l.id
           WHERE l.deleted_at IS NULL
           GROUP BY l.id, pp.name, pt.name, sd.full_name, t.code, t.name,
                    sd.active_team_code, sd.active_team_name
           ORDER BY l.prospect_score DESC, l.updated_at DESC`
        ),
        db.query<LeadProjectOption>(
          `SELECT id, code, name, city FROM public.property_projects ORDER BY code ASC`
        ),
        db.query<LeadPropertyTypeOption>(
          `SELECT id, project_id AS "projectId", code, name
           FROM public.property_types WHERE is_active = true ORDER BY code ASC`
        ),
        db.query<LeadTeamOption>(
          `SELECT id, code, name FROM public.teams
           WHERE is_active = true ORDER BY code ASC`
        ),
        db.query<{
          profile_id: string;
          full_name: string;
          system_role: string;
          is_active: boolean;
          active_team_id: string | null;
          active_team_code: string | null;
        }>(
          `SELECT profile_id, full_name, system_role, is_active,
                  active_team_id, active_team_code
           FROM public.v_staff_directory`
        ),
      ]);

      return {
        leads: leadRows.rows.map((row) => ({
          id: row.id,
          fullName: row.full_name,
          phone: row.phone,
          email: row.email,
          occupation: row.occupation,
          leadSource: row.lead_source as LeadSource,
          assignedSalesId: row.assigned_sales_id,
          assignedSalesName: row.assigned_sales_name ?? 'Sales FIM',
          teamId: row.team_id,
          teamCode: row.team_code ?? row.active_team_code ?? '-',
          teamName: row.team_name ?? row.active_team_name ?? '-',
          budgetAmount: Number(row.budget_amount),
          preferredCity: row.preferred_city,
          preferredProjectId: row.preferred_project_id,
          preferredProjectName: row.preferred_project_name,
          preferredPropertyTypeId: row.preferred_property_type_id,
          preferredPropertyTypeName: row.preferred_property_type_name,
          preferredPaymentMethod: row.preferred_payment_method as PaymentMethod | null,
          purchaseTimeline: row.purchase_timeline as PurchaseTimeline,
          paymentReadiness: row.payment_readiness as PaymentReadiness,
          prospectScore: Number(row.prospect_score),
          leadTemperature: row.lead_temperature as LeadTemperature,
          pipelineStage: row.pipeline_stage as PipelineStage,
          lostReason: row.lost_reason,
          overdueTasksCount: Number(row.overdue_tasks_count),
          hasBooking: row.has_booking,
          lastInteractionAt: row.last_interaction_at,
          updatedAt: row.updated_at,
        })),
        projects: projectRows.rows,
        propertyTypes: propertyTypeRows.rows,
        teams: teamRows.rows,
        salesOptions:
          actor.systemRole === 'SALES'
            ? []
            : staffRows.rows
                .filter(
                  (staff) =>
                    staff.system_role === 'SALES' &&
                    staff.is_active &&
                    Boolean(staff.active_team_id) &&
                    (actor.systemRole === 'ADMIN' || staff.active_team_id === actor.activeTeamId)
                )
                .map((staff) => ({
                  id: staff.profile_id,
                  fullName: staff.full_name,
                  teamId: staff.active_team_id as string,
                  teamCode: staff.active_team_code ?? '-',
                }))
                .sort((a, b) => a.fullName.localeCompare(b.fullName)),
      };
    });
  },

  async createLead(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createLeadSchema>
  ) {
    let targetSalesId = actor.userId;
    let targetTeamId = actor.activeTeamId;

    if (actor.systemRole === 'SALES') {
      if (!actor.activeTeamId) {
        throw new AppError({
          message: 'Akun Sales Anda belum tergabung dalam tim penjualan aktif.',
          category: 'BUSINESS_RULE_ERROR',
          code: 'SALES_WITHOUT_ACTIVE_TEAM',
          statusCode: 422,
        });
      }
    } else if (actor.systemRole === 'SUPERVISOR') {
      if (!actor.activeTeamId) {
        throw new AppError({
          message: 'Akun Supervisor Anda belum memimpin tim aktif.',
          category: 'BUSINESS_RULE_ERROR',
          code: 'SUPERVISOR_WITHOUT_ACTIVE_TEAM',
          statusCode: 422,
        });
      }
      targetSalesId = input.assignedSalesId ?? actor.userId;
    } else {
      if (!input.assignedSalesId || !input.teamId) {
        throw new AppError({
          message: 'Admin wajib memilih Tim dan Sales penanggung jawab saat membuat Lead.',
          category: 'VALIDATION_ERROR',
          code: 'ASSIGNEE_REQUIRED_FOR_ADMIN',
          statusCode: 400,
        });
      }
      targetSalesId = input.assignedSalesId;
      targetTeamId = input.teamId;
    }

    if (!targetTeamId) {
      throw new AppError({
        message: 'Tim penjualan aktif tidak ditemukan untuk Lead ini.',
        category: 'BUSINESS_RULE_ERROR',
        code: 'LEAD_TEAM_REQUIRED',
        statusCode: 422,
      });
    }

    let lead: Record<string, unknown> & { id: string; full_name: string };
    try {
      lead = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const leadResult = await db.query<Record<string, unknown> & { id: string; full_name: string }>(
          `INSERT INTO public.leads
             (full_name, phone, email, occupation, lead_source, assigned_sales_id,
              team_id, budget_amount, preferred_city, preferred_project_id,
              preferred_property_type_id, preferred_payment_method, purchase_timeline,
              payment_readiness, pipeline_stage, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'NEW', $15)
           RETURNING *`,
          [
            input.fullName,
            input.phone,
            input.email ?? null,
            input.occupation ?? null,
            input.leadSource,
            targetSalesId,
            targetTeamId,
            input.budgetAmount,
            input.preferredCity ?? null,
            input.preferredProjectId ?? null,
            input.preferredPropertyTypeId ?? null,
            input.preferredPaymentMethod ?? null,
            input.purchaseTimeline,
            input.paymentReadiness,
            actor.userId,
          ]
        );
        const createdLead = leadResult.rows[0];
        if (!createdLead) throw new Error('LEAD_CREATION_FAILED');

        await db.query(
          `INSERT INTO public.lead_pipeline_histories
             (lead_id, from_stage, to_stage, notes, changed_by)
           VALUES ($1, NULL, 'NEW', $2, $3)`,
          [createdLead.id, 'Pembuatan data Lead awal.', actor.userId]
        );
        await db.query(
          `INSERT INTO public.lead_assignment_histories
             (lead_id, from_sales_id, to_sales_id, from_team_id, to_team_id,
              reason, assigned_by)
           VALUES ($1, NULL, $2, NULL, $3, $4, $5)`,
          [createdLead.id, targetSalesId, targetTeamId, 'Penugasan awal saat pembuatan Lead.', actor.userId]
        );
        return createdLead;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      lead.id,
      'PROFILE_UPDATE'
    );
    return {
      ...lead,
      prospect_score: scoring.totalScore,
      lead_temperature: scoring.temperature,
      score_breakdown: scoring.breakdown,
    };
  },

  async updateLeadQualification(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof updateLeadQualificationSchema>
  ) {
    try {
      await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const existingResult = await db.query<{
          id: string;
          assigned_sales_id: string;
          team_id: string;
        }>(
          `SELECT id, assigned_sales_id, team_id
           FROM public.leads WHERE id = $1`,
          [input.leadId]
        );
        const existing = existingResult.rows[0];
        if (!existing) throw new Error('LEAD_NOT_FOUND');
        assertResourceOwnership(actor, existing.assigned_sales_id, existing.team_id);

        await db.query(
          `UPDATE public.leads
           SET full_name = $2, email = $3, occupation = $4, budget_amount = $5,
               preferred_city = $6, preferred_project_id = $7,
               preferred_property_type_id = $8, preferred_payment_method = $9,
               purchase_timeline = $10, payment_readiness = $11,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [
            input.leadId,
            input.fullName,
            input.email ?? null,
            input.occupation ?? null,
            input.budgetAmount,
            input.preferredCity ?? null,
            input.preferredProjectId ?? null,
            input.preferredPropertyTypeId ?? null,
            input.preferredPaymentMethod ?? null,
            input.purchaseTimeline,
            input.paymentReadiness,
          ]
        );
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      input.leadId,
      'PROFILE_UPDATE'
    );
    return { leadId: input.leadId, scoring };
  },

  async softDeleteLead(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof deleteLeadSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const result = await db.query<{ result: { lead_id: string; deleted_at: string } }>(
          'SELECT public.rpc_soft_delete_lead($1, $2) AS result',
          [input.leadId, input.reason]
        );
        const row = result.rows[0]?.result;
        if (!row) throw new Error('LEAD_DELETE_FAILED');
        return row;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },
};
