-- Menyelaraskan kolom status generated dari schema lokal lama dengan status
-- komisi FIM-Property yang baru. Snapshot NULL berarti belum dikonfigurasi;
-- nilai komisi 0 tidak menghasilkan status tambahan di luar kontrak bisnis.

BEGIN;

DO $migration$
DECLARE
    v_is_generated BOOLEAN;
BEGIN
    SELECT a.attgenerated = 's'
    INTO v_is_generated
    FROM pg_attribute AS a
    WHERE a.attrelid = 'public.deals'::regclass
      AND a.attname = 'developer_commission_status'
      AND NOT a.attisdropped;

    IF COALESCE(v_is_generated, FALSE) THEN
        ALTER TABLE public.deals
            DROP CONSTRAINT IF EXISTS chk_deals_developer_commission_status;
        DROP TRIGGER IF EXISTS trg_z_mark_unconfigured_deal_commission ON public.deals;
        ALTER TABLE public.deals DROP COLUMN developer_commission_status;
        ALTER TABLE public.deals
            ADD COLUMN developer_commission_status TEXT
            GENERATED ALWAYS AS (
                CASE
                    WHEN commission_total_snapshot IS NULL THEN 'BELUM DIKONFIGURASI'::text
                    WHEN commission_total_snapshot <= 0 THEN 'SUDAH DITERIMA'::text
                    WHEN COALESCE(commission_received_amount, 0) <= 0 THEN 'BELUM DITERIMA'::text
                    WHEN commission_received_amount < commission_total_snapshot THEN 'DITERIMA SEBAGIAN'::text
                    ELSE 'SUDAH DITERIMA'::text
                END
            ) STORED;
    END IF;
END;
$migration$;

DO $constraint$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.deals'::regclass
          AND conname = 'chk_deals_developer_commission_status'
    ) THEN
        ALTER TABLE public.deals
            ADD CONSTRAINT chk_deals_developer_commission_status
            CHECK (
                developer_commission_status IS NULL
                OR developer_commission_status IN (
                    'BELUM DIKONFIGURASI',
                    'BELUM DITERIMA',
                    'DITERIMA SEBAGIAN',
                    'SUDAH DITERIMA'
                )
            );
    END IF;
END;
$constraint$;

COMMIT;
