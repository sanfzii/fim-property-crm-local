import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewDealContractSchema, uploadDealContractSchema } from './transactions.schemas';

const ids = {
  bookingId: 'a0000000-0000-4000-8000-000000000001',
  dealId: 'a0000000-0000-4000-8000-000000000002',
};

test('pengajuan PDF kontrak menerima nomor dokumen opsional dan membatasi format data', () => {
  assert.deepEqual(uploadDealContractSchema.parse(ids), ids);
  assert.equal(
    uploadDealContractSchema.parse({ ...ids, contractDocNumber: ' PPJB-2026-001 ' })
      .contractDocNumber,
    'PPJB-2026-001'
  );
  assert.equal(uploadDealContractSchema.safeParse({ ...ids, dealId: 'invalid' }).success, false);
});

test('verifikasi kontrak menerima persetujuan dan mewajibkan alasan penolakan', () => {
  assert.equal(
    reviewDealContractSchema.safeParse({ ...ids, decision: 'VERIFIED' }).success,
    true
  );
  assert.equal(
    reviewDealContractSchema.safeParse({ ...ids, decision: 'REJECTED' }).success,
    false
  );
  assert.equal(
    reviewDealContractSchema.safeParse({
      ...ids,
      decision: 'REJECTED',
      notes: 'Tanda tangan konsumen belum lengkap',
    }).success,
    true
  );
});
