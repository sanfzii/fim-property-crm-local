BEGIN;

ALTER TABLE public.deals
  ADD COLUMN contract_verification_status TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN contract_submitted_by UUID NULL REFERENCES public.profiles(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN contract_verified_by_admin_id UUID NULL REFERENCES public.profiles(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN contract_verified_at TIMESTAMPTZ NULL,
  ADD COLUMN contract_verification_notes TEXT NULL,
  ADD CONSTRAINT chk_deals_contract_verification_status
    CHECK (contract_verification_status IN ('NOT_SUBMITTED', 'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED'));

-- PDF kontrak yang sudah tersimpan sebelum workflow verifikasi ini berasal dari
-- proses transisi Admin, sehingga dipertahankan sebagai dokumen terverifikasi.
UPDATE public.deals
SET contract_verification_status = 'VERIFIED'
WHERE contract_file_path IS NOT NULL;

COMMIT;
