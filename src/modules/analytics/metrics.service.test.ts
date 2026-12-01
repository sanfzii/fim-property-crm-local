import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMetrics } from './metrics.read-model';

describe('executive metrics read model', () => {
  it('normalizes PostgreSQL numeric values into the dashboard contract', () => {
    const result = normalizeMetrics({
      leads: {
        totalActiveLeads: '12' as unknown as number,
        hotLeadsCount: '3' as unknown as number,
        warmLeadsCount: 4,
        coldLeadsCount: null as unknown as number,
      },
      salesAndContracts: {
        salesClosingsCount: '2' as unknown as number,
        totalContractedSalesValue: '1500000000' as unknown as number,
        activeUnderContractCount: 1,
      },
      finance: {
        grossVerifiedCashInflow: '500' as unknown as number,
        totalRefundedOutflow: 100,
        netVerifiedCashInflow: '400' as unknown as number,
        totalForfeitedRetainedFunds: 0,
        outstandingReceivablesTotal: '900' as unknown as number,
        overdueReceivablesAmount: '100' as unknown as number,
        pendingVerificationCount: '2' as unknown as number,
      },
      unitInventory: {
        availableUnitsCount: '5' as unknown as number,
        heldUnitsCount: 1,
        unitsUnderContractOrBookedCount: 2,
        unitsFullySoldCount: 3,
      },
      kprDisbursementSummary: {
        totalApprovedLoanPlafond: '1000' as unknown as number,
        totalPrimaryDisbursed: '600' as unknown as number,
        totalSubsequentDisbursed: 200,
        totalRemainingUndisbursed: '200' as unknown as number,
      },
    });

    assert.equal(result.leads.totalActiveLeads, 12);
    assert.equal(result.salesAndContracts.totalContractedSalesValue, 1500000000);
    assert.equal(result.finance.pendingVerificationCount, 2);
  });
});
