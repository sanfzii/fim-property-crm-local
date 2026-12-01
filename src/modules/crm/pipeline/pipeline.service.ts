// Lokasi: src/modules/crm/pipeline/pipeline.service.ts

import 'server-only';

import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser } from '@/lib/db/transaction';
import { AppError, translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { assertResourceOwnership } from '@/modules/identity/auth/auth.guards';
import type { AuthenticatedUserContext } from '@/types/database.types';
import type { z } from 'zod';
import type { transitionLeadPipelineSchema } from '../crm.schemas';

const TRANSACTION_CONTROLLED_STAGES = new Set([
  'BOOKING',
  'PAYMENT_KPR_PROCESS',
  'CLOSED_WON',
]);

export const PipelineService = {
  async transitionPreTransactionStage(
    actor: AuthenticatedUserContext,
    input: z.infer<typeof transitionLeadPipelineSchema>
  ) {
    try {
      return await withDatabaseUser(getDbPool(), actor.userId, async (db) => {
        const leadResult = await db.query<Record<string, unknown> & {
          id: string;
          assigned_sales_id: string;
          team_id: string;
          pipeline_stage: string;
          budget_amount: number | string;
          purchase_timeline: string;
        }>(
          `SELECT id, assigned_sales_id, team_id, pipeline_stage,
                  budget_amount, purchase_timeline
           FROM public.leads WHERE id = $1
           FOR UPDATE`,
          [input.leadId]
        );
        const lead = leadResult.rows[0];
        if (!lead) throw new Error('LEAD_NOT_FOUND');
        assertResourceOwnership(actor, lead.assigned_sales_id, lead.team_id);

        if (lead.pipeline_stage === input.targetStage) return lead;
        if (TRANSACTION_CONTROLLED_STAGES.has(lead.pipeline_stage)) {
          throw new AppError({
            message: `Lead sedang berada pada tahap transaksi terkunci (${lead.pipeline_stage}) dan tidak dapat diubah manual lewat pipeline pra-transaksi.`,
            category: 'BUSINESS_RULE_ERROR',
            code: 'TRANSACTION_PIPELINE_STAGE_LOCKED',
            statusCode: 422,
          });
        }
        if (
          input.targetStage === 'QUALIFIED' &&
          (Number(lead.budget_amount) <= 0 || lead.purchase_timeline === 'UNSPECIFIED')
        ) {
          throw new AppError({
            message: 'Untuk memindahkan Lead ke tahap QUALIFIED, estimasi Budget dan Timeline Pembelian wajib dilengkapi terlebih dahulu.',
            category: 'BUSINESS_RULE_ERROR',
            code: 'QUALIFICATION_INCOMPLETE',
            statusCode: 422,
          });
        }

        const updatedResult = await db.query<Record<string, unknown>>(
          `UPDATE public.leads
           SET pipeline_stage = $2::public.pipeline_stage_enum,
               lost_reason = CASE
                 WHEN $2::public.pipeline_stage_enum = 'CLOSED_LOST' THEN $3
                 ELSE NULL
               END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1
           RETURNING *`,
          [input.leadId, input.targetStage, input.targetStage === 'CLOSED_LOST' ? input.lostReason : null]
        );
        const updated = updatedResult.rows[0];
        if (!updated) throw new Error('LEAD_UPDATE_FAILED');

        await db.query(
          `INSERT INTO public.lead_pipeline_histories
             (lead_id, from_stage, to_stage, notes, lost_reason, changed_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            lead.id,
            lead.pipeline_stage,
            input.targetStage,
            input.notes ?? null,
            input.targetStage === 'CLOSED_LOST' ? input.lostReason : null,
            actor.userId,
          ]
        );
        return updated;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },
};
