export type CommissionStatus =
  | 'BELUM DIKONFIGURASI'
  | 'BELUM DITERIMA'
  | 'DITERIMA SEBAGIAN'
  | 'SUDAH DITERIMA';

export interface FinanceDealRow {
  deal_id: string;
  reference_number: string;
  final_deal_value: number | string | null;
  commission_rate_snapshot: number | string | null;
  commission_total_snapshot: number | string | null;
  sales_split_rate_snapshot: number | string | null;
  supervisor_split_rate_snapshot: number | string | null;
  company_split_rate_snapshot: number | string | null;
  sales_commission_snapshot: number | string | null;
  supervisor_commission_snapshot: number | string | null;
  company_commission_snapshot: number | string | null;
  commission_received_amount: number | string | null;
  developer_commission_status: CommissionStatus | string | null;
  commission_sales_id: string | null;
  commission_supervisor_id: string | null;
  project_id: string;
  project_name: string;
  developer_name: string;
  sales_name: string | null;
  supervisor_name: string | null;
  team_name: string;
}

export interface NormalizedFinanceDeal extends FinanceDealRow {
  finalDealValue: number;
  commissionRateSnapshot: number | null;
  commissionTotalSnapshot: number | null;
  salesSplitRateSnapshot: number | null;
  supervisorSplitRateSnapshot: number | null;
  companySplitRateSnapshot: number | null;
  salesCommissionSnapshot: number | null;
  supervisorCommissionSnapshot: number | null;
  companyCommissionSnapshot: number | null;
  commissionReceivedAmount: number;
  commissionPendingAmount: number | null;
  commissionStatus: CommissionStatus;
}

function numberValue(value: number | string | null | undefined): number {
  return Number(value ?? 0);
}

export interface FinanceSummaryDealRow {
  final_deal_value: number | string | null;
  commission_total_snapshot: number | string | null;
  commission_received_amount: number | string | null;
  sales_commission_snapshot: number | string | null;
  supervisor_commission_snapshot: number | string | null;
  company_commission_snapshot: number | string | null;
}

export interface FinanceSummaryTotals {
  closingCount: number;
  totalTransactionValue: number;
  estimatedDeveloperCommission: number;
  commissionReceived: number;
  commissionPending: number;
  salesAllocation: number;
  supervisorAllocation: number;
  companyAllocation: number;
  unconfiguredClosingCount: number;
}

export interface FinanceScope {
  clause: string;
  params: string[];
}

/**
 * Scope monitoring pembayaran/KPR berdasarkan pemilik transaksi.
 * Alias hanya berasal dari query internal, bukan input pengguna.
 */
export function scopeBookingFinancialData(
  role: 'ADMIN' | 'SUPERVISOR' | 'SALES',
  userId: string,
  activeTeamId: string | null,
  alias = 'b'
): FinanceScope {
  if (role === 'ADMIN') return { clause: '', params: [] };
  if (role === 'SUPERVISOR') {
    return activeTeamId
      ? { clause: ` AND ${alias}.team_id = $1`, params: [activeTeamId] }
      : { clause: ' AND FALSE', params: [] };
  }
  return {
    clause: ` AND ${alias}.current_sales_id = $1`,
    params: [userId],
  };
}

export function summarizeCommissionRows(
  rows: FinanceSummaryDealRow[]
): FinanceSummaryTotals {
  const configuredRows = rows.filter((row) => row.commission_total_snapshot !== null);
  const estimatedDeveloperCommission = configuredRows.reduce(
    (sum, row) => sum + numberValue(row.commission_total_snapshot),
    0
  );
  const commissionReceived = configuredRows.reduce(
    (sum, row) => sum + numberValue(row.commission_received_amount),
    0
  );

  return {
    closingCount: rows.length,
    totalTransactionValue: rows.reduce(
      (sum, row) => sum + numberValue(row.final_deal_value),
      0
    ),
    estimatedDeveloperCommission,
    commissionReceived,
    commissionPending: Math.max(estimatedDeveloperCommission - commissionReceived, 0),
    salesAllocation: configuredRows.reduce(
      (sum, row) => sum + numberValue(row.sales_commission_snapshot),
      0
    ),
    supervisorAllocation: configuredRows.reduce(
      (sum, row) => sum + numberValue(row.supervisor_commission_snapshot),
      0
    ),
    companyAllocation: configuredRows.reduce(
      (sum, row) => sum + numberValue(row.company_commission_snapshot),
      0
    ),
    unconfiguredClosingCount: rows.length - configuredRows.length,
  };
}

export function getSalaryEstimateForRole(
  role: 'ADMIN' | 'SUPERVISOR' | 'SALES',
  salary: SalaryEstimate
): SalaryEstimate | null {
  return role === 'ADMIN' ? salary : null;
}

function nullableNumber(value: number | string | null | undefined): number | null {
  return value === null || value === undefined ? null : numberValue(value);
}

function resolveCommissionStatus(
  status: string | null,
  total: number | null,
  received: number
): CommissionStatus {
  if (total === null) return 'BELUM DIKONFIGURASI';
  if (status === 'BELUM DIKONFIGURASI') return status;
  if (received <= 0) return 'BELUM DITERIMA';
  if (received >= total) return 'SUDAH DITERIMA';
  return 'DITERIMA SEBAGIAN';
}

export function normalizeFinanceDeal(row: FinanceDealRow): NormalizedFinanceDeal {
  const commissionTotalSnapshot = nullableNumber(row.commission_total_snapshot);
  const commissionReceivedAmount = numberValue(row.commission_received_amount);

  return {
    ...row,
    finalDealValue: numberValue(row.final_deal_value),
    commissionRateSnapshot: nullableNumber(row.commission_rate_snapshot),
    commissionTotalSnapshot,
    salesSplitRateSnapshot: nullableNumber(row.sales_split_rate_snapshot),
    supervisorSplitRateSnapshot: nullableNumber(row.supervisor_split_rate_snapshot),
    companySplitRateSnapshot: nullableNumber(row.company_split_rate_snapshot),
    salesCommissionSnapshot: nullableNumber(row.sales_commission_snapshot),
    supervisorCommissionSnapshot: nullableNumber(row.supervisor_commission_snapshot),
    companyCommissionSnapshot: nullableNumber(row.company_commission_snapshot),
    commissionReceivedAmount,
    commissionPendingAmount:
      commissionTotalSnapshot === null
        ? null
        : Math.max(commissionTotalSnapshot - commissionReceivedAmount, 0),
    commissionStatus: resolveCommissionStatus(
      row.developer_commission_status,
      commissionTotalSnapshot,
      commissionReceivedAmount
    ),
  };
}

export interface SalaryEstimateInput {
  activeSalesCount: number;
  activeSupervisorCount: number;
  salesBaseSalary: number | string;
  supervisorBaseSalary: number | string;
}

export interface SalaryEstimate extends SalaryEstimateInput {
  salesBaseSalary: number;
  supervisorBaseSalary: number;
  salesSalaryEstimate: number;
  supervisorSalaryEstimate: number;
  totalSalaryEstimate: number;
}

export function calculateSalaryEstimate(input: SalaryEstimateInput): SalaryEstimate {
  const salesBaseSalary = numberValue(input.salesBaseSalary);
  const supervisorBaseSalary = numberValue(input.supervisorBaseSalary);
  const salesSalaryEstimate = input.activeSalesCount * salesBaseSalary;
  const supervisorSalaryEstimate = input.activeSupervisorCount * supervisorBaseSalary;

  return {
    ...input,
    salesBaseSalary,
    supervisorBaseSalary,
    salesSalaryEstimate,
    supervisorSalaryEstimate,
    totalSalaryEstimate: salesSalaryEstimate + supervisorSalaryEstimate,
  };
}
