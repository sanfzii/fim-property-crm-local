export interface StandardizedExecutiveMetrics {
  leads: {
    totalActiveLeads: number;
    hotLeadsCount: number;
    warmLeadsCount: number;
    coldLeadsCount: number;
  };
  salesAndContracts: {
    salesClosingsCount: number;
    totalContractedSalesValue: number;
    activeUnderContractCount: number;
  };
  finance: {
    grossVerifiedCashInflow: number;
    totalRefundedOutflow: number;
    netVerifiedCashInflow: number;
    totalForfeitedRetainedFunds: number;
    outstandingReceivablesTotal: number;
    overdueReceivablesAmount: number;
    pendingVerificationCount: number;
  };
  unitInventory: {
    availableUnitsCount: number;
    heldUnitsCount: number;
    unitsUnderContractOrBookedCount: number;
    unitsFullySoldCount: number;
  };
  kprDisbursementSummary: {
    totalApprovedLoanPlafond: number;
    totalPrimaryDisbursed: number;
    totalSubsequentDisbursed: number;
    totalRemainingUndisbursed: number;
  };
}

export function normalizeMetrics(raw: StandardizedExecutiveMetrics): StandardizedExecutiveMetrics {
  const toNumber = (value: number | string | null | undefined) => Number(value ?? 0);

  return {
    leads: {
      totalActiveLeads: toNumber(raw.leads?.totalActiveLeads),
      hotLeadsCount: toNumber(raw.leads?.hotLeadsCount),
      warmLeadsCount: toNumber(raw.leads?.warmLeadsCount),
      coldLeadsCount: toNumber(raw.leads?.coldLeadsCount),
    },
    salesAndContracts: {
      salesClosingsCount: toNumber(raw.salesAndContracts?.salesClosingsCount),
      totalContractedSalesValue: toNumber(raw.salesAndContracts?.totalContractedSalesValue),
      activeUnderContractCount: toNumber(raw.salesAndContracts?.activeUnderContractCount),
    },
    finance: {
      grossVerifiedCashInflow: toNumber(raw.finance?.grossVerifiedCashInflow),
      totalRefundedOutflow: toNumber(raw.finance?.totalRefundedOutflow),
      netVerifiedCashInflow: toNumber(raw.finance?.netVerifiedCashInflow),
      totalForfeitedRetainedFunds: toNumber(raw.finance?.totalForfeitedRetainedFunds),
      outstandingReceivablesTotal: toNumber(raw.finance?.outstandingReceivablesTotal),
      overdueReceivablesAmount: toNumber(raw.finance?.overdueReceivablesAmount),
      pendingVerificationCount: toNumber(raw.finance?.pendingVerificationCount),
    },
    unitInventory: {
      availableUnitsCount: toNumber(raw.unitInventory?.availableUnitsCount),
      heldUnitsCount: toNumber(raw.unitInventory?.heldUnitsCount),
      unitsUnderContractOrBookedCount: toNumber(raw.unitInventory?.unitsUnderContractOrBookedCount),
      unitsFullySoldCount: toNumber(raw.unitInventory?.unitsFullySoldCount),
    },
    kprDisbursementSummary: {
      totalApprovedLoanPlafond: toNumber(raw.kprDisbursementSummary?.totalApprovedLoanPlafond),
      totalPrimaryDisbursed: toNumber(raw.kprDisbursementSummary?.totalPrimaryDisbursed),
      totalSubsequentDisbursed: toNumber(raw.kprDisbursementSummary?.totalSubsequentDisbursed),
      totalRemainingUndisbursed: toNumber(raw.kprDisbursementSummary?.totalRemainingUndisbursed),
    },
  };
}
