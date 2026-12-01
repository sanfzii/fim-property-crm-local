-- Status komisi adalah snapshot yang disimpan pada Deal. Database lokal lama
-- pernah membuatnya sebagai generated column; ubah kembali menjadi kolom biasa
-- agar trigger lifecycle dapat menyimpan status historis tanpa konflik.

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
            ALTER COLUMN developer_commission_status DROP EXPRESSION;
    END IF;
END;
$migration$;

COMMIT;
