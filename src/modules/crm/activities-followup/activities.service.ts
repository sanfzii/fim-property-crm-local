// Lokasi: src/modules/crm/activities-followup/activities.service.ts

import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { assertResourceOwnership } from '@/modules/identity/auth/auth.guards';
import { ProspectScoringUseCase } from '@/modules/crm/scoring-usecase/scoring.usecase';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type { z } from 'zod';
import type {
  completeFollowUpTaskSchema,
  createFollowUpTaskSchema,
  logLeadActivitySchema,
} from '../crm.schemas';

export const ActivitiesAndFollowUpService = {
  async logInteractionActivity(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof logLeadActivitySchema>
  ) {
    let activity: Record<string, unknown> & { id: string; lead_id: string };
    try {
      activity = await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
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
        const nowIso = new Date().toISOString();

        const activityResult = await db.query<Record<string, unknown> & { id: string; lead_id: string }>(
          `INSERT INTO public.lead_activities
             (lead_id, sales_id, channel, interaction_at, summary, customer_response)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING *`,
          [lead.id, actor.userId, input.channel, nowIso, input.summary, input.customerResponse]
        );
        const createdActivity = activityResult.rows[0];
        if (!createdActivity) throw new Error('ACTIVITY_CREATION_FAILED');

        const nextStage = lead.pipeline_stage === 'NEW' ? 'CONTACTED' : lead.pipeline_stage;
        await db.query(
          `UPDATE public.leads
           SET last_interaction_at = $2, pipeline_stage = $3,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [lead.id, nowIso, nextStage]
        );
        if (lead.pipeline_stage === 'NEW') {
          await db.query(
            `INSERT INTO public.lead_pipeline_histories
               (lead_id, from_stage, to_stage, notes, changed_by)
             VALUES ($1, 'NEW', 'CONTACTED', $2, $3)`,
            [lead.id, 'Kontak komunikasi pertama dicatat.', actor.userId]
          );
        }
        return createdActivity;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }

    const scoring = await ProspectScoringUseCase.recalculateAndPersistForLead(
      activity.lead_id,
      'ACTIVITY_ADDED'
    );
    return { activity, scoring };
  },

  async createFollowUpTask(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof createFollowUpTaskSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const leadResult = await db.query<{
          id: string;
          assigned_sales_id: string;
          team_id: string;
        }>(
          `SELECT id, assigned_sales_id, team_id FROM public.leads WHERE id = $1`,
          [input.leadId]
        );
        const lead = leadResult.rows[0];
        if (!lead) throw new Error('LEAD_NOT_FOUND');
        assertResourceOwnership(actor, lead.assigned_sales_id, lead.team_id);

        if (input.relatedKprApplicationId) {
          const relation = await db.query<{ id: string }>(
            `SELECT k.id
             FROM public.kpr_applications AS k
             INNER JOIN public.bookings AS b ON b.id = k.booking_id
             WHERE k.id = $1 AND b.lead_id = $2`,
            [input.relatedKprApplicationId, lead.id]
          );
          if (!relation.rows[0]) {
            throw new AppError({
              message: 'Pengajuan KPR yang ditautkan tidak ditemukan atau bukan milik Lead terkait.',
              category: 'BUSINESS_RULE_ERROR',
              code: 'INVALID_FOLLOW_UP_KPR_LINK',
              statusCode: 422,
            });
          }
        }

        if (input.relatedScheduleId) {
          const relation = await db.query<{ id: string }>(
            `SELECT ps.id
             FROM public.payment_schedules AS ps
             INNER JOIN public.bookings AS b ON b.id = ps.booking_id
             WHERE ps.id = $1 AND b.lead_id = $2`,
            [input.relatedScheduleId, lead.id]
          );
          if (!relation.rows[0]) {
            throw new AppError({
              message: 'Jadwal tagihan yang ditautkan tidak ditemukan atau bukan milik Lead terkait.',
              category: 'BUSINESS_RULE_ERROR',
              code: 'INVALID_FOLLOW_UP_SCHEDULE_LINK',
              statusCode: 422,
            });
          }
        }

        const assignedSalesId = actor.systemRole === 'SALES'
          ? actor.userId
          : input.assignedSalesId ?? lead.assigned_sales_id;
        const sourceType = actor.systemRole === 'SUPERVISOR' || actor.systemRole === 'ADMIN'
          ? 'SUPERVISOR_INSTRUCTION'
          : 'MANUAL_SALES';
        const taskResult = await db.query<Record<string, unknown>>(
          `INSERT INTO public.follow_up_tasks
             (lead_id, assigned_sales_id, related_schedule_id, related_kpr_application_id,
              title, description, due_at, priority, source_type, status, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', $10)
           RETURNING *`,
          [
            lead.id,
            assignedSalesId,
            input.relatedScheduleId ?? null,
            input.relatedKprApplicationId ?? null,
            input.title,
            input.description ?? null,
            input.dueAt,
            input.priority,
            sourceType,
            actor.userId,
          ]
        );
        const task = taskResult.rows[0];
        if (!task) throw new Error('TASK_CREATION_FAILED');
        return task;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },

  async completeFollowUpTask(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof completeFollowUpTaskSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const existingResult = await db.query<{
          id: string;
          assigned_sales_id: string;
          team_id: string;
          status: string;
        }>(
          `SELECT t.id, t.assigned_sales_id, l.team_id, t.status
           FROM public.follow_up_tasks AS t
           INNER JOIN public.leads AS l ON l.id = t.lead_id
           WHERE t.id = $1`,
          [input.taskId]
        );
        const existing = existingResult.rows[0];
        if (!existing) throw new Error('TASK_NOT_FOUND');
        assertResourceOwnership(actor, existing.assigned_sales_id, existing.team_id);
        if (existing.status !== 'PENDING' && existing.status !== 'OVERDUE') {
          throw new AppError({
            message: `Tugas follow-up berstatus [${existing.status}] dan tidak dapat diselesaikan lagi.`,
            category: 'CONFLICT_ERROR',
            code: 'TASK_ALREADY_FINALIZED',
            statusCode: 409,
          });
        }

        const updatedResult = await db.query<Record<string, unknown>>(
          `UPDATE public.follow_up_tasks
           SET status = 'COMPLETED', completion_notes = $2,
               completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status IN ('PENDING', 'OVERDUE')
           RETURNING *`,
          [input.taskId, input.completionNotes]
        );
        const updated = updatedResult.rows[0];
        if (!updated) throw new Error('TASK_UPDATE_FAILED');
        return updated;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },
};
