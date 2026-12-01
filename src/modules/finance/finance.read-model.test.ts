import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSalaryEstimate,
  normalizeFinanceDeal,
  type FinanceDealRow,
} from './finance.read-model';

test('normalisasi Deal menghitung komisi belum diterima tanpa memasukkan pembayaran konsumen', () => {
  const row: FinanceDealRow = {
    deal_id: 'deal-1',
    reference_number: 'DL-001',
    final_deal_value: '500000000',
    commission_rate_snapshot: '5',
    commission_total_snapshot: '25000000',
    sales_split_rate_snapshot: '70',
    supervisor_split_rate_snapshot: '15',
    company_split_rate_snapshot: '15',
    sales_commission_snapshot: '17500000',
    supervisor_commission_snapshot: '3750000',
    company_commission_snapshot: '3750000',
    commission_received_amount: '10000000',
    developer_commission_status: 'DITERIMA SEBAGIAN',
    commission_sales_id: 'sales-1',
    commission_supervisor_id: 'supervisor-1',
    project_id: 'project-1',
    project_name: 'Griya FIM',
    developer_name: 'Developer A',
    sales_name: 'Sales Satu',
    supervisor_name: 'Supervisor Satu',
    team_name: 'Tim Alpha',
  };

  assert.deepEqual(normalizeFinanceDeal(row), {
    ...row,
    finalDealValue: 500_000_000,
    commissionRateSnapshot: 5,
    commissionTotalSnapshot: 25_000_000,
    salesSplitRateSnapshot: 70,
    supervisorSplitRateSnapshot: 15,
    companySplitRateSnapshot: 15,
    salesCommissionSnapshot: 17_500_000,
    supervisorCommissionSnapshot: 3_750_000,
    companyCommissionSnapshot: 3_750_000,
    commissionReceivedAmount: 10_000_000,
    commissionPendingAmount: 15_000_000,
    commissionStatus: 'DITERIMA SEBAGIAN',
  });
});

test('Deal lama tanpa snapshot diberi status belum dikonfigurasi', () => {
  const normalized = normalizeFinanceDeal({
    deal_id: 'deal-2',
    reference_number: 'DL-002',
    final_deal_value: 300_000_000,
    commission_rate_snapshot: null,
    commission_total_snapshot: null,
    sales_split_rate_snapshot: null,
    supervisor_split_rate_snapshot: null,
    company_split_rate_snapshot: null,
    sales_commission_snapshot: null,
    supervisor_commission_snapshot: null,
    company_commission_snapshot: null,
    commission_received_amount: 0,
    developer_commission_status: null,
    commission_sales_id: null,
    commission_supervisor_id: null,
    project_id: 'project-2',
    project_name: 'Griya Lama',
    developer_name: 'Developer B',
    sales_name: null,
    supervisor_name: null,
    team_name: 'Tim Beta',
  });

  assert.equal(normalized.commissionStatus, 'BELUM DIKONFIGURASI');
  assert.equal(normalized.commissionPendingAmount, null);
});

test('estimasi beban gaji memakai staf aktif dan nilai konfigurasi jabatan', () => {
  assert.deepEqual(
    calculateSalaryEstimate({
      activeSalesCount: 4,
      activeSupervisorCount: 2,
      salesBaseSalary: '2000000',
      supervisorBaseSalary: 5_000_000,
    }),
    {
      activeSalesCount: 4,
      activeSupervisorCount: 2,
      salesBaseSalary: 2_000_000,
      supervisorBaseSalary: 5_000_000,
      salesSalaryEstimate: 8_000_000,
      supervisorSalaryEstimate: 10_000_000,
      totalSalaryEstimate: 18_000_000,
    }
  );
});
