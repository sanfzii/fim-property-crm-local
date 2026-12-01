// Lokasi: src/modules/crm/scoring-usecase/scoring.usecase.ts
// Kalkulasi skor Lead dengan sumber data PostgreSQL lokal.

import 'server-only';

import { getDbAdminPool } from '@/lib/db/pool';
import { withSystemTransaction } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { calculateProspectScore } from '@/modules/shared/scoring-calculator/prospect-scoring.calculator';
import type {
  InteractionResponse,
  PaymentReadiness,
  PurchaseTimeline,
  SiteVisitOutcome,
  SiteVisitStatus,
} from '@/types/database.types';

export const ProspectScoringUseCase = {
  async recalculateAndPersistForLead(
    leadId: string,
    triggerSource:
      | 'PROFILE_UPDATE'
      | 'ACTIVITY_ADDED'
      | 'SITE_VISIT_UPDATE'
      | 'CATALOG_PRICE_CHANGE'
  ) {
    try {
      return await withSystemTransaction(getDbAdminPool(), async (db) => {
        const leadResult = await db.query<{
          id: string;
          budget_amount: number | string;
          preferred_project_id: string | null;
          preferred_property_type_id: string | null;
          purchase_timeline: string;
          payment_readiness: string;
          prospect_score: number;
          lead_temperature: string;
        }>(
          `SELECT id, budget_amount, preferred_project_id, preferred_property_type_id,
                  purchase_timeline, payment_readiness, prospect_score, lead_temperature
           FROM public.leads WHERE id = $1`,
          [leadId]
        );
        const lead = leadResult.rows[0];
        if (!lead) throw new Error('LEAD_NOT_FOUND');

        const unitValues: string[] = [];
        let unitFilter = '';
        if (lead.preferred_property_type_id) {
          unitValues.push(lead.preferred_property_type_id);
          unitFilter = `AND property_type_id = $${unitValues.length}`;
        } else if (lead.preferred_project_id) {
          unitValues.push(lead.preferred_project_id);
          unitFilter = `AND project_id = $${unitValues.length}`;
        }
        const minUnitResult = await db.query<{ catalog_price: number | string }>(
          `SELECT catalog_price
           FROM public.units
           WHERE status = 'AVAILABLE' ${unitFilter}
           ORDER BY catalog_price ASC
           LIMIT 1`,
          unitValues
        );
        const referenceMinUnitPrice = minUnitResult.rows[0]
          ? Number(minUnitResult.rows[0].catalog_price)
          : null;

        const [activityResult, visitResult] = await Promise.all([
          db.query<{ customer_response: InteractionResponse }>(
            `SELECT customer_response
             FROM public.lead_activities
             WHERE lead_id = $1
             ORDER BY interaction_at DESC
             LIMIT 1`,
            [leadId]
          ),
          db.query<{ status: SiteVisitStatus; customer_interest_outcome: SiteVisitOutcome | null }>(
            `SELECT status, customer_interest_outcome
             FROM public.site_visits
             WHERE lead_id = $1 AND status IN ('COMPLETED', 'SCHEDULED', 'RESCHEDULED')
             ORDER BY scheduled_at DESC
             LIMIT 1`,
            [leadId]
          ),
        ]);

        const latestSiteVisit = visitResult.rows[0]
          ? {
              status: visitResult.rows[0].status,
              outcome: visitResult.rows[0].customer_interest_outcome,
            }
          : null;
        const scoringResult = calculateProspectScore({
          budgetAmount: Number(lead.budget_amount),
          referenceMinUnitPrice,
          purchaseTimeline: lead.purchase_timeline as PurchaseTimeline,
          paymentReadiness: lead.payment_readiness as PaymentReadiness,
          latestInteractionResponse: activityResult.rows[0]?.customer_response ?? null,
          latestSiteVisit,
        });

        await db.query(
          `UPDATE public.leads
           SET prospect_score = $2,
               lead_temperature = $3,
               score_breakdown = $4::jsonb,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [leadId, scoringResult.totalScore, scoringResult.temperature, JSON.stringify(scoringResult.breakdown)]
        );

        if (
          lead.prospect_score !== scoringResult.totalScore ||
          lead.lead_temperature !== scoringResult.temperature
        ) {
          await db.query(
            `INSERT INTO public.lead_score_histories
               (lead_id, old_score, new_score, old_temperature, new_temperature,
                score_breakdown, trigger_source)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
            [
              leadId,
              lead.prospect_score,
              scoringResult.totalScore,
              lead.lead_temperature,
              scoringResult.temperature,
              JSON.stringify(scoringResult.breakdown),
              triggerSource,
            ]
          );
        }

        return scoringResult;
      });
    } catch (error) {
      throw translateDatabaseOrRpcError(error);
    }
  },
};
