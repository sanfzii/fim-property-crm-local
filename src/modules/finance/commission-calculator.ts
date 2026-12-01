export const DEFAULT_COMMISSION_SPLIT = {
  salesSplitRate: 70,
  supervisorSplitRate: 15,
} as const;

export type CommissionAllocation = {
  isConfigured: boolean;
  totalCommission: number | null;
  salesRate: number;
  supervisorRate: number;
  companyRate: number;
  salesCommission: number | null;
  supervisorCommission: number | null;
  companyCommission: number | null;
};

export type CommissionAllocationInput = {
  transactionValue: number;
  developerCommissionRate: number | null;
  salesSplitRate: number;
  supervisorSplitRate: number;
};

function assertPercentage(name: string, value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error(`${name} harus berada di antara 0 dan 100 persen`);
  }
}

function assertMoney(value: number) {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Nilai transaksi tidak boleh negatif');
  }
}

export function calculateCommissionAllocation(
  input: CommissionAllocationInput
): CommissionAllocation {
  assertMoney(input.transactionValue);
  assertPercentage('Rate komisi developer', input.developerCommissionRate ?? 0);
  assertPercentage('Bagian Sales', input.salesSplitRate);
  assertPercentage('Bagian Supervisor', input.supervisorSplitRate);

  const companyRate = 100 - input.salesSplitRate - input.supervisorSplitRate;
  if (companyRate < 0) {
    throw new Error('Total pembagian komisi tidak boleh melebihi 100 persen');
  }

  const base = {
    isConfigured: input.developerCommissionRate !== null,
    totalCommission: null,
    salesRate: input.salesSplitRate,
    supervisorRate: input.supervisorSplitRate,
    companyRate,
    salesCommission: null,
    supervisorCommission: null,
    companyCommission: null,
  } satisfies CommissionAllocation;

  if (input.developerCommissionRate === null) {
    return base;
  }

  const totalCommission = Math.round(
    (input.transactionValue * input.developerCommissionRate) / 100
  );
  const salesCommission = Math.round(
    (totalCommission * input.salesSplitRate) / 100
  );
  const supervisorCommission = Math.round(
    (totalCommission * input.supervisorSplitRate) / 100
  );
  const companyCommission =
    totalCommission - salesCommission - supervisorCommission;

  return {
    ...base,
    totalCommission,
    salesCommission,
    supervisorCommission,
    companyCommission,
  };
}
