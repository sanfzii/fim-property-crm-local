// Lokasi: src/modules/crm/site-visits/site-visits.service.ts

import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { assertResourceOwnership } from '@/modules/identity/auth/auth.guards';
import { ProspectScoringUseCase } from '@/modules/crm/scoring-usecase/scoring.usecase';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type {
  SiteVisitLeadOption,
  SiteVisitProjectOption,
  SiteVisitRowDto,
  SiteVisitUnitOption,
} from '@/components/site-visits/SiteVisitsWorkspaceClient';
import type { SiteVisitOutcome, SiteVisitStatus } from '@/types/database.types';
import type { z } from 'zod';
import type {
  cancelSiteVisitSchema,
  completeSiteVisitSchema,
  rescheduleSiteVisitSchema,
  scheduleSiteVisitSchema,
} from '../crm.schemas';

export const SiteVisitsService = {
  async getWorkspace(actor: AuthenticatedUserContext): Promise<{
    siteVisits: SiteVisitRowDto[];
    leads: SiteVisitLeadOption[];
    projects: SiteVisitProjectOption[];
    availableUnits: SiteVisitUnitOption[];
  }> {
    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      const [visits, leads, projects, units, staff] = await Promise.all([
        db.query<{
          id: string;
          lead_id: string;
          sales_id: string;
          project_id: string;
          unit_id: string | null;
          scheduled_at: string;
          preparation_notes: string | null;
          status: string;
          customer_interest_outcome: string | null;
          evaluation_notes: string | null;
          completed_at: string | null;
          reschedule_history: {
            previousScheduledAt: string;
            scheduledAt: string;
            note: string;
            changedAt: string;
          }[];
          cancellation_reason: string | null;
          cancelled_at: string | null;
          lead_name: string | null;
          lead_phone: string | null;
          project_name: string | null;
          unit_code: string | null;
          sales_name: string | null;
          active_team_code: string | null;
        }>(
          `SELECT sv.id, sv.lead_id, sv.sales_id, sv.project_id, sv.unit_id,
                  sv.scheduled_at, sv.preparation_notes, sv.status,
                  sv.customer_interest_outcome, sv.evaluation_notes, sv.completed_at,
                  sv.reschedule_history, sv.cancellation_reason, sv.cancelled_at,
                  l.full_name AS lead_name, l.phone AS lead_phone,
                  pp.name AS project_name, u.unit_code,
                  sd.full_name AS sales_name, sd.active_team_code
           FROM public.site_visits sv
           LEFT JOIN public.leads l ON l.id = sv.lead_id
           LEFT JOIN public.property_projects pp ON pp.id = sv.project_id
           LEFT JOIN public.units u ON u.id = sv.unit_id
           LEFT JOIN public.v_staff_directory sd ON sd.profile_id = sv.sales_id
           ORDER BY sv.scheduled_at DESC`
        ),
        db.query<SiteVisitLeadOption & { preferred_project_id: string | null }>(
          `SELECT id, full_name AS "fullName", phone,
                  preferred_project_id
           FROM public.leads ORDER BY full_name ASC`
        ),
        db.query<SiteVisitProjectOption>(
          `SELECT id, code, name FROM public.property_projects ORDER BY code ASC`
        ),
        db.query<SiteVisitUnitOption & { status: string }>(
          `SELECT id, project_id AS "projectId", unit_code AS "unitCode",
                  block_number AS "blockNumber", status
           FROM public.units ORDER BY unit_code ASC`
        ),
        db.query<{ profile_id: string; full_name: string; active_team_code: string | null }>(
          `SELECT profile_id, full_name, active_team_code FROM public.v_staff_directory`
        ),
      ]);

      const leadOptions: SiteVisitLeadOption[] = leads.rows.map((lead) => ({
        id: lead.id,
        fullName: lead.fullName,
        phone: lead.phone,
        preferredProjectId: lead.preferred_project_id,
      }));
      const projectOptions = projects.rows;
      const staffMap = new Map(staff.rows.map((item) => [item.profile_id, item]));

      return {
        siteVisits: visits.rows.map((visit) => ({
          id: visit.id,
          leadId: visit.lead_id,
          leadName: visit.lead_name ?? 'Prospek FIM',
          leadPhone: visit.lead_phone ?? '-',
          salesId: visit.sales_id,
          salesName: visit.sales_name ?? staffMap.get(visit.sales_id)?.full_name ?? 'Sales FIM',
          teamCode: visit.active_team_code ?? staffMap.get(visit.sales_id)?.active_team_code ?? '-',
          projectId: visit.project_id,
          projectName: visit.project_name ?? 'Proyek FIM',
          unitId: visit.unit_id,
          unitCode: visit.unit_code,
          scheduledAt: visit.scheduled_at,
          preparationNotes: visit.preparation_notes,
          status: visit.status as SiteVisitStatus,
          outcome: visit.customer_interest_outcome as SiteVisitOutcome | null,
          evaluationNotes: visit.evaluation_notes,
          completedAt: visit.completed_at,
          rescheduleHistory: visit.reschedule_history,
          cancellationReason: visit.cancellation_reason,
          cancelledAt: visit.cancelled_at,
        })),
        leads: leadOptions,
        projects: projectOptions,
        availableUnits: units.rows
          .filter((unit) => unit.status === 'AVAILABLE')
          .map((unit) => ({
            id: unit.id,
            projectId: unit.projectId,
            unitCode: unit.unitCode,
            blockNumber: unit.blockNumber,
          })),
      };
    });
  },

  async scheduleSiteVisit(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof scheduleSiteVisitSchema>
  ) {
    let visit: Record<string, unknown> & { id: string; lead_id: string };
    try {
      visit = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const leadResult = await db.query<{
          id: string;
          assigned_sales_id: string;
          team_id: string;
          pipeline_stage: string;
        }>(
          `SELECT id, assigned_sales_id, team_id, pipeline_stage
           FROM public.leads WHERE id = $1`,
          [input.leadId]
        );
        const lead = leadResult.rows[0];
        if (!lead) throw new Error('LEAD_NOT_FOUND');
        assertResourceOwnership(actor, lead.assigned_sales_id, lead.team_id);

        const visitResult = await db.query<Record<string, unknown> & { id: string; lead_id: string }>(
          `INSERT INTO public.site_visits
             (lead_id, sales_id, project_id, unit_id, scheduled_at, preparation_notes, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'SCHEDULED')
           RETURNING *`,
          [
            lead.id,
            lead.assigned_sales_id,
            input.projectId,
            input.unitId ?? null,
            input.scheduledAt,
            input.preparationNotes ?? null,
          ]
        );
        const createdVisit = visitResult.rows[0];
        if (!createdVisit) throw new Error('SITE_VISIT_CREATION_FAILED');

        if (['NEW', 'CONTACTED', 'QUALIFIED'].includes(lead.pipeline_stage)) {
          await db.query(
            `UPDATE public.leads
             SET pipeline_stage = 'SITE_VISIT', updated_at = CURRENT_TIMESTAMP
             WHERE id = $1`,
            [lead.id]
          );
          await db.query(
            `INSERT INTO public.lead_pipeline_histories
               (lead_id, from_stage, to_stage, notes, changed_by)
             VALUES ($1, $2, 'SITE_VISIT', $3, $4)`,
            [lead.id, lead.pipeline_stage, 'Penjadwalan survei lokasi perumahan (Site Visit).', actor.userId]
          );
        }
        return createdVisit;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      visit.lead_id,
      'SITE_VISIT_UPDATE'
    );
    return { visit, scoring };
  },

  async completeSiteVisit(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof completeSiteVisitSchema>
  ) {
    let visit: Record<string, unknown> & { lead_id: string };
    try {
      visit = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const existingResult = await db.query<{
          id: string;
          lead_id: string;
          sales_id: string;
          team_id: string;
          status: string;
        }>(
          `SELECT sv.id, sv.lead_id, sv.sales_id, l.team_id, sv.status
           FROM public.site_visits AS sv
           INNER JOIN public.leads AS l ON l.id = sv.lead_id
           WHERE sv.id = $1`,
          [input.siteVisitId]
        );
        const existing = existingResult.rows[0];
        if (!existing) throw new Error('SITE_VISIT_NOT_FOUND');
        assertResourceOwnership(actor, existing.sales_id, existing.team_id);
        if (existing.status !== 'SCHEDULED' && existing.status !== 'RESCHEDULED') {
          throw new AppError({
            message: `Jadwal Site Visit berstatus [${existing.status}] dan tidak dapat diselesaikan ulang.`,
            category: 'CONFLICT_ERROR',
            code: 'SITE_VISIT_ALREADY_FINALIZED',
            statusCode: 409,
          });
        }

        const updatedResult = await db.query<Record<string, unknown> & { lead_id: string }>(
          `UPDATE public.site_visits
           SET status = 'COMPLETED', customer_interest_outcome = $2,
               evaluation_notes = $3, completed_at = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status IN ('SCHEDULED', 'RESCHEDULED')
           RETURNING *`,
          [input.siteVisitId, input.customerInterestOutcome, input.evaluationNotes]
        );
        const updated = updatedResult.rows[0];
        if (!updated) throw new Error('SITE_VISIT_UPDATE_FAILED');
        return updated;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      visit.lead_id,
      'SITE_VISIT_UPDATE'
    );
    return { visit, scoring };
  },

  async rescheduleSiteVisit(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof rescheduleSiteVisitSchema>
  ) {
    let visit: Record<string, unknown> & { lead_id: string };
    try {
      visit = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const existingResult = await db.query<{
          id: string;
          lead_id: string;
          sales_id: string;
          team_id: string;
          status: string;
        }>(
          `SELECT sv.id, sv.lead_id, sv.sales_id, l.team_id, sv.status
           FROM public.site_visits AS sv
           INNER JOIN public.leads AS l ON l.id = sv.lead_id
           WHERE sv.id = $1
           FOR UPDATE OF sv`,
          [input.siteVisitId]
        );
        const existing = existingResult.rows[0];
        if (!existing) throw new Error('SITE_VISIT_NOT_FOUND');
        assertResourceOwnership(actor, existing.sales_id, existing.team_id);
        if (existing.status !== 'SCHEDULED' && existing.status !== 'RESCHEDULED') {
          throw new AppError({
            message: `Survei berstatus [${existing.status}] dan tidak dapat dijadwalkan ulang.`,
            category: 'CONFLICT_ERROR',
            code: 'SITE_VISIT_ALREADY_FINALIZED',
            statusCode: 409,
          });
        }

        const updatedResult = await db.query<Record<string, unknown> & { lead_id: string }>(
          `UPDATE public.site_visits
           SET scheduled_at = $2,
               status = 'RESCHEDULED',
               reschedule_history = reschedule_history || jsonb_build_array(
                 jsonb_build_object(
                   'previousScheduledAt', scheduled_at,
                   'scheduledAt', $2::timestamptz,
                   'note', $3,
                   'changedBy', $4,
                   'changedAt', clock_timestamp()
                 )
               ),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status IN ('SCHEDULED', 'RESCHEDULED')
           RETURNING *`,
          [input.siteVisitId, input.scheduledAt, input.reason, actor.userId]
        );
        const updated = updatedResult.rows[0];
        if (!updated) throw new Error('SITE_VISIT_UPDATE_FAILED');
        return updated;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      visit.lead_id,
      'SITE_VISIT_UPDATE'
    );
    return { visit, scoring };
  },

  async cancelSiteVisit(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof cancelSiteVisitSchema>
  ) {
    let visit: Record<string, unknown> & { lead_id: string };
    try {
      visit = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const existingResult = await db.query<{
          id: string;
          lead_id: string;
          sales_id: string;
          team_id: string;
          status: string;
        }>(
          `SELECT sv.id, sv.lead_id, sv.sales_id, l.team_id, sv.status
           FROM public.site_visits AS sv
           INNER JOIN public.leads AS l ON l.id = sv.lead_id
           WHERE sv.id = $1
           FOR UPDATE OF sv`,
          [input.siteVisitId]
        );
        const existing = existingResult.rows[0];
        if (!existing) throw new Error('SITE_VISIT_NOT_FOUND');
        assertResourceOwnership(actor, existing.sales_id, existing.team_id);
        if (existing.status !== 'SCHEDULED' && existing.status !== 'RESCHEDULED') {
          throw new AppError({
            message: `Survei berstatus [${existing.status}] dan tidak dapat dibatalkan.`,
            category: 'CONFLICT_ERROR',
            code: 'SITE_VISIT_ALREADY_FINALIZED',
            statusCode: 409,
          });
        }

        const updatedResult = await db.query<Record<string, unknown> & { lead_id: string }>(
          `UPDATE public.site_visits
           SET status = 'CANCELLED',
               cancellation_reason = $2,
               cancelled_at = CURRENT_TIMESTAMP,
               cancelled_by = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status IN ('SCHEDULED', 'RESCHEDULED')
           RETURNING *`,
          [input.siteVisitId, input.reason, actor.userId]
        );
        const updated = updatedResult.rows[0];
        if (!updated) throw new Error('SITE_VISIT_UPDATE_FAILED');
        return updated;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      visit.lead_id,
      'SITE_VISIT_UPDATE'
    );
    return { visit, scoring };
  },
};
