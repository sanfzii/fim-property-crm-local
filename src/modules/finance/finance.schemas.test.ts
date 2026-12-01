import test from 'node:test';
import assert from 'node:assert/strict';
import {
  financeSettingsSchema,
  projectCommissionRateSchema,
  recordDeveloperCommissionReceiptSchema,
} from './finance.schemas';

test('schema konfigurasi finance menerima skema 70/10/20 dan menolak total di atas 100', () => {
  assert.equal(
    financeSettingsSchema.parse({
      salesSplitRate: 70,
      supervisorSplitRate: 10,
      salesBaseSalary: 2_000_000,
      supervisorBaseSalary: 5_000_000,
    }).supervisorSplitRate,
    10
  );

  assert.throws(() =>
    financeSettingsSchema.parse({
      salesSplitRate: 80,
      supervisorSplitRate: 25,
      salesBaseSalary: 2_000_000,
      supervisorBaseSalary: 5_000_000,
    })
  );
});

test('schema rate proyek mengizinkan null sebagai status belum dikonfigurasi', () => {
  assert.equal(
    projectCommissionRateSchema.parse({ projectId: crypto.randomUUID(), rate: null }).rate,
    null
  );
  assert.throws(() =>
    projectCommissionRateSchema.parse({ projectId: crypto.randomUUID(), rate: 101 })
  );
});

test('schema penerimaan komisi menolak jumlah nol atau negatif', () => {
  assert.throws(() =>
    recordDeveloperCommissionReceiptSchema.parse({
      dealId: crypto.randomUUID(),
      amount: 0,
    })
  );
  assert.equal(
    recordDeveloperCommissionReceiptSchema.parse({
      dealId: crypto.randomUUID(),
      amount: 12_500_000,
      receivedOn: '2026-11-28',
      notes: 'Pembayaran tahap pertama',
    }).amount,
    12_500_000
  );
});
