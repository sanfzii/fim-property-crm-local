import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCommissionAllocation,
  DEFAULT_COMMISSION_SPLIT,
} from './commission-calculator';

test('menghitung total komisi developer dan alokasi default 70/15/15', () => {
  assert.deepEqual(
    calculateCommissionAllocation({
      transactionValue: 500_000_000,
      developerCommissionRate: 5,
      salesSplitRate: 70,
      supervisorSplitRate: 15,
    }),
    {
      isConfigured: true,
      totalCommission: 25_000_000,
      salesRate: 70,
      supervisorRate: 15,
      companyRate: 15,
      salesCommission: 17_500_000,
      supervisorCommission: 3_750_000,
      companyCommission: 3_750_000,
    }
  );
});

test('menggunakan bagian perusahaan sebagai sisa pada skema 70/10/20', () => {
  assert.deepEqual(
    calculateCommissionAllocation({
      transactionValue: 100_000_000,
      developerCommissionRate: 10,
      salesSplitRate: 70,
      supervisorSplitRate: 10,
    }),
    {
      isConfigured: true,
      totalCommission: 10_000_000,
      salesRate: 70,
      supervisorRate: 10,
      companyRate: 20,
      salesCommission: 7_000_000,
      supervisorCommission: 1_000_000,
      companyCommission: 2_000_000,
    }
  );
});

test('mengembalikan status belum dikonfigurasi tanpa mengarang rate developer', () => {
  assert.deepEqual(
    calculateCommissionAllocation({
      transactionValue: 500_000_000,
      developerCommissionRate: null,
      ...DEFAULT_COMMISSION_SPLIT,
    }),
    {
      isConfigured: false,
      totalCommission: null,
      salesRate: 70,
      supervisorRate: 15,
      companyRate: 15,
      salesCommission: null,
      supervisorCommission: null,
      companyCommission: null,
    }
  );
});

test('menolak pembagian yang totalnya melebihi 100 persen', () => {
  assert.throws(
    () =>
      calculateCommissionAllocation({
        transactionValue: 500_000_000,
        developerCommissionRate: 5,
        salesSplitRate: 80,
        supervisorSplitRate: 25,
      }),
    /total pembagian komisi/i
  );
});

test('membulatkan rupiah dan tetap membuat alokasi tepat sama dengan total komisi', () => {
  const allocation = calculateCommissionAllocation({
    transactionValue: 123_456_789,
    developerCommissionRate: 3.33,
    salesSplitRate: 70,
    supervisorSplitRate: 15,
  });

  assert.equal(allocation.totalCommission, 4_111_111);
  assert.equal(
    allocation.salesCommission! +
      allocation.supervisorCommission! +
      allocation.companyCommission!,
    allocation.totalCommission
  );
});
