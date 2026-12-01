import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSalaryEstimateForRole,
  scopeBookingFinancialData,
  summarizeCommissionRows,
  type FinanceSummaryDealRow,
  type SalaryEstimate,
} from './finance.read-model';

const salary: SalaryEstimate = {
  activeSalesCount: 3,
  activeSupervisorCount: 1,
  salesBaseSalary: 2_000_000,
  supervisorBaseSalary: 5_000_000,
  salesSalaryEstimate: 6_000_000,
  supervisorSalaryEstimate: 5_000_000,
  totalSalaryEstimate: 11_000_000,
};

test('agregasi komisi hanya memakai snapshot Deal dan memisahkan Deal belum konfigurasi', () => {
  const rows: FinanceSummaryDealRow[] = [
    {
      final_deal_value: '500000000',
      commission_total_snapshot: '25000000',
      commission_received_amount: '10000000',
      sales_commission_snapshot: '17500000',
      supervisor_commission_snapshot: '3750000',
      company_commission_snapshot: '3750000',
    },
    {
      final_deal_value: '300000000',
      commission_total_snapshot: null,
      commission_received_amount: '0',
      sales_commission_snapshot: null,
      supervisor_commission_snapshot: null,
      company_commission_snapshot: null,
    },
  ];

  assert.deepEqual(summarizeCommissionRows(rows), {
    closingCount: 2,
    totalTransactionValue: 800_000_000,
    estimatedDeveloperCommission: 25_000_000,
    commissionReceived: 10_000_000,
    commissionPending: 15_000_000,
    salesAllocation: 17_500_000,
    supervisorAllocation: 3_750_000,
    companyAllocation: 3_750_000,
    unconfiguredClosingCount: 1,
  });
});

test('estimasi gaji hanya dikirim untuk role Admin', () => {
  assert.deepEqual(getSalaryEstimateForRole('ADMIN', salary), salary);
  assert.equal(getSalaryEstimateForRole('SUPERVISOR', salary), null);
  assert.equal(getSalaryEstimateForRole('SALES', salary), null);
});

test('scope monitoring pembayaran dan KPR mengikuti role dan tim aktif', () => {
  assert.deepEqual(scopeBookingFinancialData('ADMIN', 'admin-1', null), {
    clause: '',
    params: [],
  });
  assert.deepEqual(scopeBookingFinancialData('SUPERVISOR', 'sup-1', 'team-1'), {
    clause: ' AND b.team_id = $1',
    params: ['team-1'],
  });
  assert.deepEqual(scopeBookingFinancialData('SUPERVISOR', 'sup-1', null), {
    clause: ' AND FALSE',
    params: [],
  });
  assert.deepEqual(scopeBookingFinancialData('SALES', 'sales-1', 'team-1'), {
    clause: ' AND b.current_sales_id = $1',
    params: ['sales-1'],
  });
});
