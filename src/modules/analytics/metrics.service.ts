// Layanan agregasi metrik eksekutif berbasis PostgreSQL lokal.

import 'server-only';
import { getDbPool } from '@/lib/db/pool';
import { withDatabaseUser, type DatabaseExecutor } from '@/lib/db/transaction';
import { translateDatabaseOrRpcError } from '@/lib/errors/app-error';
import { requireAuthContext } from '@/lib/auth/server';
import {
  normalizeMetrics,
  type StandardizedExecutiveMetrics,
} from './metrics.read-model';

export { normalizeMetrics, type StandardizedExecutiveMetrics } from './metrics.read-model';

interface LeadMetricRow {
  lead_temperature: string;
}

interface DealMetricRow {
  final_deal_value: number | string | null;
  sales_outcome_status: string;
  contract_status: string;
}

interface AmountRow {
  paid_amount?: number | string | null;
  refund_amount?: number | string | null;
  forfeited_retained_amount?: number | string | null;
  remaining_amount?: number | string | null;
  status?: string;
}

interface UnitMetricRow {
  status: string;
}

interface KprMetricRow {
  approved_loan_amount: number | string | null;
  primary_disbursed_amount: number | string | null;
  subsequent_disbursed_amount: number | string | null;
  remaining_undisbursed_amount: number | string | null;
}

function numberValue(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

async function getMetricsFromTables(
  db: DatabaseExecutor
): Promise<StandardizedExecutiveMetrics> {
  const [leadsRes, dealsRes, verifiedPaymentsRes, pendingPaymentsRes, refundsRes, cancelledBookingsRes, schedulesRes, unitsRes, kprAppsRes] = await Promise.all([
    db.query<LeadMetricRow>(
      `SELECT lead_temperature
       FROM public.leads
       WHERE pipeline_stage NOT IN ('CLOSED_WON', 'CLOSED_LOST')`
    ),
    db.query<DealMetricRow>(
      `SELECT final_deal_value, sales_outcome_status, contract_status
       FROM public.deals`
    ),
    db.query<AmountRow>(
      `SELECT paid_amount
       FROM public.payment_records
       WHERE verification_status = 'VERIFIED'`
    ),
    db.query<{ id: string }>(
      `SELECT id
       FROM public.payment_records
       WHERE verification_status = 'PENDING_VERIFICATION'`
    ),
    db.query<AmountRow>(
      `SELECT refund_amount
       FROM public.refund_transactions
       WHERE status = 'COMPLETED'`
    ),
    db.query<AmountRow>(
      `SELECT forfeited_retained_amount
       FROM public.bookings
       WHERE status = 'CANCELLED'`
    ),
    db.query<AmountRow>(
      `SELECT remaining_amount, status
       FROM public.payment_schedules
       WHERE status IN ('UNPAID', 'PARTIALLY_PAID', 'OVERDUE')`
    ),
    db.query<UnitMetricRow>('SELECT status FROM public.units'),
    db.query<KprMetricRow>(
      `SELECT approved_loan_amount, primary_disbursed_amount,
              subsequent_disbursed_amount, remaining_undisbursed_amount
       FROM public.kpr_applications
       WHERE application_status IN ('APPROVED', 'COMPLETED')
         AND approved_loan_amount IS NOT NULL`
    ),
  ]);

  const leads = leadsRes.rows;
  const deals = dealsRes.rows;
  const verifiedPayments = verifiedPaymentsRes.rows;
  const refunds = refundsRes.rows;
  const cancelledBookings = cancelledBookingsRes.rows;
  const schedules = schedulesRes.rows;
  const units = unitsRes.rows;
  const kprApps = kprAppsRes.rows;
  const closedWonDeals = deals.filter((deal) => deal.sales_outcome_status === 'CLOSED_WON');
  const grossVerifiedCashInflow = verifiedPayments.reduce(
    (sum, row) => sum + numberValue(row.paid_amount),
    0
  );
  const totalRefundedOutflow = refunds.reduce(
    (sum, row) => sum + numberValue(row.refund_amount),
    0
  );

  return {
    leads: {
      totalActiveLeads: leads.length,
      hotLeadsCount: leads.filter((row) => row.lead_temperature === 'HOT').length,
      warmLeadsCount: leads.filter((row) => row.lead_temperature === 'WARM').length,
      coldLeadsCount: leads.filter((row) => row.lead_temperature === 'COLD').length,
    },
    salesAndContracts: {
      salesClosingsCount: closedWonDeals.length,
      totalContractedSalesValue: closedWonDeals.reduce(
        (sum, row) => sum + numberValue(row.final_deal_value),
        0
      ),
      activeUnderContractCount: deals.filter(
        (row) => row.contract_status === 'UNDER_CONTRACT'
      ).length,
    },
    finance: {
      grossVerifiedCashInflow,
      totalRefundedOutflow,
      netVerifiedCashInflow: grossVerifiedCashInflow - totalRefundedOutflow,
      totalForfeitedRetainedFunds: cancelledBookings.reduce(
        (sum, row) => sum + numberValue(row.forfeited_retained_amount),
        0
      ),
      outstandingReceivablesTotal: schedules.reduce(
        (sum, row) => sum + numberValue(row.remaining_amount),
        0
      ),
      overdueReceivablesAmount: schedules
        .filter((row) => row.status === 'OVERDUE')
        .reduce((sum, row) => sum + numberValue(row.remaining_amount), 0),
      pendingVerificationCount: pendingPaymentsRes.rows.length,
    },
    unitInventory: {
      availableUnitsCount: units.filter((row) => row.status === 'AVAILABLE').length,
      heldUnitsCount: units.filter((row) => row.status === 'HELD').length,
      unitsUnderContractOrBookedCount: units.filter((row) => row.status === 'BOOKED').length,
      unitsFullySoldCount: units.filter((row) => row.status === 'SOLD').length,
    },
    kprDisbursementSummary: {
      totalApprovedLoanPlafond: kprApps.reduce(
        (sum, row) => sum + numberValue(row.approved_loan_amount),
        0
      ),
      totalPrimaryDisbursed: kprApps.reduce(
        (sum, row) => sum + numberValue(row.primary_disbursed_amount),
        0
      ),
      totalSubsequentDisbursed: kprApps.reduce(
        (sum, row) => sum + numberValue(row.subsequent_disbursed_amount),
        0
      ),
      totalRemainingUndisbursed: kprApps.reduce(
        (sum, row) => sum + numberValue(row.remaining_undisbursed_amount),
        0
      ),
    },
  };
}

export const ExecutiveMetricsService = {
  async getStandardizedMetrics(): Promise<StandardizedExecutiveMetrics> {
    const actor = await requireAuthContext(['ADMIN', 'SUPERVISOR', 'SALES']);

    return withDatabaseUser(getDbPool(), actor.userId, async (db) => {
      try {
        const rpcResult = await db.query<{ metrics: StandardizedExecutiveMetrics | null }>(
          'SELECT public.rpc_get_executive_metrics() AS metrics'
        );
        const rpcMetrics = rpcResult.rows[0]?.metrics;
        if (rpcMetrics) {
          return normalizeMetrics(rpcMetrics);
        }
      } catch (error) {
        // Database versions created before the metrics RPC still use the fallback below.
        if ((error as { code?: string }).code !== '42883') {
          throw translateDatabaseOrRpcError(error);
        }
      }

      return normalizeMetrics(await getMetricsFromTables(db));
    });
  },
};
