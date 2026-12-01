-- ============================================================================
-- FILE: 20260301001100_finance_commissions_and_salary.sql
-- TUJUAN: Pencatatan komisi developer, snapshot pembagian komisi, penerimaan
--         komisi, dan estimasi beban gaji bulanan FIM-Property.
--
-- Komisi hanya dihitung dari Deal CLOSED_WON. Nilai transaksi konsumen,
-- pembayaran konsumen, dan pencairan KPR tetap menjadi monitoring transaksi,
-- bukan pendapatan perusahaan.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Konfigurasi komisi proyek dan kebijakan keuangan
-- ----------------------------------------------------------------------------
ALTER TABLE public.property_projects
    ADD COLUMN IF NOT EXISTS developer_commission_rate NUMERIC(5,2) NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.property_projects'::regclass
          AND conname = 'chk_property_projects_commission_rate'
    ) THEN
        ALTER TABLE public.property_projects
            ADD CONSTRAINT chk_property_projects_commission_rate
            CHECK (
                developer_commission_rate IS NULL
                OR (developer_commission_rate >= 0 AND developer_commission_rate <= 100)
            );
    END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.finance_settings (
    id BOOLEAN NOT NULL DEFAULT TRUE,
    sales_split_rate NUMERIC(5,2) NOT NULL DEFAULT 70,
    supervisor_split_rate NUMERIC(5,2) NOT NULL DEFAULT 15,
    sales_base_salary NUMERIC(15,2) NOT NULL DEFAULT 2000000,
    supervisor_base_salary NUMERIC(15,2) NOT NULL DEFAULT 5000000,
    updated_by UUID NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT finance_settings_pkey PRIMARY KEY (id),
    CONSTRAINT finance_settings_id_check CHECK (id = TRUE),
    CONSTRAINT chk_finance_split_rates CHECK (
        sales_split_rate BETWEEN 0 AND 100
        AND supervisor_split_rate BETWEEN 0 AND 100
        AND sales_split_rate + supervisor_split_rate <= 100
    ),
    CONSTRAINT chk_finance_salaries CHECK (
        sales_base_salary >= 0 AND supervisor_base_salary >= 0
    ),
    CONSTRAINT fk_finance_settings_updated_by
        FOREIGN KEY (updated_by) REFERENCES public.profiles(id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);

INSERT INTO public.finance_settings (id)
VALUES (TRUE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.project_commission_rate_histories (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL,
    old_rate NUMERIC(5,2) NULL,
    new_rate NUMERIC(5,2) NULL,
    changed_by UUID NULL,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT project_commission_rate_histories_pkey PRIMARY KEY (id),
    CONSTRAINT fk_project_commission_rate_histories_project
        FOREIGN KEY (project_id) REFERENCES public.property_projects(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_project_commission_rate_histories_changed_by
        FOREIGN KEY (changed_by) REFERENCES public.profiles(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_project_commission_history_rates CHECK (
        (old_rate IS NULL OR old_rate BETWEEN 0 AND 100)
        AND (new_rate IS NULL OR new_rate BETWEEN 0 AND 100)
        AND old_rate IS DISTINCT FROM new_rate
    )
);

-- ----------------------------------------------------------------------------
-- 2. Snapshot komisi pada Deal
-- ----------------------------------------------------------------------------
ALTER TABLE public.deals
    ADD COLUMN IF NOT EXISTS commission_sales_id UUID NULL,
    ADD COLUMN IF NOT EXISTS commission_rate_snapshot NUMERIC(5,2) NULL,
    ADD COLUMN IF NOT EXISTS commission_total_snapshot NUMERIC(15,2) NULL,
    ADD COLUMN IF NOT EXISTS sales_split_rate_snapshot NUMERIC(5,2) NULL,
    ADD COLUMN IF NOT EXISTS supervisor_split_rate_snapshot NUMERIC(5,2) NULL,
    ADD COLUMN IF NOT EXISTS company_split_rate_snapshot NUMERIC(5,2) NULL,
    ADD COLUMN IF NOT EXISTS sales_commission_snapshot NUMERIC(15,2) NULL,
    ADD COLUMN IF NOT EXISTS supervisor_commission_snapshot NUMERIC(15,2) NULL,
    ADD COLUMN IF NOT EXISTS company_commission_snapshot NUMERIC(15,2) NULL,
    ADD COLUMN IF NOT EXISTS commission_received_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS commission_supervisor_id UUID NULL,
    ADD COLUMN IF NOT EXISTS developer_commission_status TEXT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.deals'::regclass
          AND conname = 'fk_deals_commission_sales'
    ) THEN
        ALTER TABLE public.deals
            ADD CONSTRAINT fk_deals_commission_sales
            FOREIGN KEY (commission_sales_id) REFERENCES public.profiles(id)
            ON UPDATE CASCADE ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.deals'::regclass
          AND conname = 'deals_commission_supervisor_id_fkey'
    ) THEN
        ALTER TABLE public.deals
            ADD CONSTRAINT deals_commission_supervisor_id_fkey
            FOREIGN KEY (commission_supervisor_id) REFERENCES public.profiles(id)
            ON UPDATE CASCADE ON DELETE RESTRICT;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.deals'::regclass
          AND conname = 'chk_deals_commission_received'
    ) THEN
        ALTER TABLE public.deals
            ADD CONSTRAINT chk_deals_commission_received
            CHECK (
                commission_received_amount >= 0
                AND (
                    commission_total_snapshot IS NULL
                    OR commission_received_amount <= commission_total_snapshot
                )
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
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
$$;

CREATE INDEX IF NOT EXISTS idx_deals_commission_sales
    ON public.deals(commission_sales_id, sales_outcome_status);
CREATE INDEX IF NOT EXISTS idx_deals_commission_supervisor
    ON public.deals(commission_supervisor_id, sales_outcome_status);

-- ----------------------------------------------------------------------------
-- 3. Penerimaan komisi developer dan audit backfill Deal lama
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.developer_commission_receipts (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    deal_id UUID NOT NULL,
    amount NUMERIC(15,2) NOT NULL,
    recorded_by UUID NOT NULL,
    notes TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    received_on DATE NULL,
    transfer_reference VARCHAR(120) NULL,
    CONSTRAINT developer_commission_receipts_pkey PRIMARY KEY (id),
    CONSTRAINT fk_developer_commission_receipts_deal
        FOREIGN KEY (deal_id) REFERENCES public.deals(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_developer_commission_receipts_recorded_by
        FOREIGN KEY (recorded_by) REFERENCES public.profiles(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_developer_commission_receipts_amount CHECK (amount > 0)
);

CREATE INDEX IF NOT EXISTS idx_developer_commission_receipts_deal
    ON public.developer_commission_receipts(deal_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.deal_commission_backfill_audits (
    id UUID NOT NULL DEFAULT gen_random_uuid(),
    deal_id UUID NOT NULL,
    actor_user_id UUID NOT NULL,
    commission_rate NUMERIC(5,2) NOT NULL,
    commission_total NUMERIC(15,2) NOT NULL,
    sales_split_rate NUMERIC(5,2) NOT NULL,
    supervisor_split_rate NUMERIC(5,2) NOT NULL,
    company_split_rate NUMERIC(5,2) NOT NULL,
    supervisor_id UUID NULL,
    previous_snapshot JSONB NOT NULL,
    new_snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT deal_commission_backfill_audits_pkey PRIMARY KEY (id),
    CONSTRAINT fk_deal_commission_backfill_audits_deal
        FOREIGN KEY (deal_id) REFERENCES public.deals(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_deal_commission_backfill_audits_actor
        FOREIGN KEY (actor_user_id) REFERENCES public.profiles(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_deal_commission_backfill_audits_supervisor
        FOREIGN KEY (supervisor_id) REFERENCES public.profiles(id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_deal_commission_backfill_rate CHECK (commission_rate BETWEEN 0 AND 100),
    CONSTRAINT chk_deal_commission_backfill_splits CHECK (
        sales_split_rate BETWEEN 0 AND 100
        AND supervisor_split_rate BETWEEN 0 AND 100
        AND company_split_rate BETWEEN 0 AND 100
        AND sales_split_rate + supervisor_split_rate + company_split_rate = 100
    )
);

CREATE INDEX IF NOT EXISTS idx_deal_commission_backfill_audits_deal
    ON public.deal_commission_backfill_audits(deal_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Trigger dan RPC lifecycle komisi
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.snapshot_deal_commission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
DECLARE
    v_rate NUMERIC(5,2);
    v_sales_rate NUMERIC(5,2);
    v_supervisor_rate NUMERIC(5,2);
    v_total NUMERIC(15,2);
    v_supervisor_id UUID;
BEGIN
    IF NEW.sales_outcome_status = 'CLOSED_WON'
       AND (TG_OP = 'INSERT' OR OLD.sales_outcome_status IS DISTINCT FROM 'CLOSED_WON')
       AND NEW.commission_total_snapshot IS NULL THEN
        SELECT pp.developer_commission_rate
        INTO v_rate
        FROM public.units AS u
        JOIN public.property_projects AS pp ON pp.id = u.project_id
        WHERE u.id = NEW.unit_id;

        IF v_rate IS NULL THEN
            NEW.developer_commission_status := 'BELUM DIKONFIGURASI';
            RETURN NEW;
        END IF;

        SELECT sales_split_rate, supervisor_split_rate
        INTO v_sales_rate, v_supervisor_rate
        FROM public.finance_settings
        WHERE id = TRUE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Pengaturan pembagian komisi belum tersedia';
        END IF;

        SELECT tm.profile_id
        INTO v_supervisor_id
        FROM public.team_memberships AS tm
        JOIN public.profiles AS p ON p.id = tm.profile_id
        WHERE tm.team_id = NEW.team_id
          AND tm.membership_role = 'TEAM_SUPERVISOR'
          AND tm.is_active = TRUE
          AND p.is_active = TRUE
        ORDER BY tm.joined_at DESC
        LIMIT 1;

        v_total := round(NEW.final_deal_value * v_rate / 100, 2);
        NEW.commission_sales_id := NEW.current_sales_id;
        NEW.commission_supervisor_id := v_supervisor_id;
        NEW.commission_rate_snapshot := v_rate;
        NEW.commission_total_snapshot := v_total;
        NEW.sales_split_rate_snapshot := v_sales_rate;
        NEW.supervisor_split_rate_snapshot := v_supervisor_rate;
        NEW.company_split_rate_snapshot := 100 - v_sales_rate - v_supervisor_rate;
        NEW.sales_commission_snapshot := round(v_total * v_sales_rate / 100, 2);
        NEW.supervisor_commission_snapshot := round(v_total * v_supervisor_rate / 100, 2);
        NEW.company_commission_snapshot :=
            v_total - NEW.sales_commission_snapshot - NEW.supervisor_commission_snapshot;
        NEW.developer_commission_status := CASE
            WHEN COALESCE(NEW.commission_received_amount, 0) = 0 THEN 'BELUM DITERIMA'
            WHEN COALESCE(NEW.commission_received_amount, 0) >= v_total THEN 'SUDAH DITERIMA'
            ELSE 'DITERIMA SEBAGIAN'
        END;
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_developer_commission_receipt()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
DECLARE
    v_total NUMERIC(15,2);
    v_received NUMERIC(15,2);
    v_status public.deal_sales_outcome_enum;
    v_new_received NUMERIC(15,2);
BEGIN
    SELECT commission_total_snapshot, commission_received_amount, sales_outcome_status
    INTO v_total, v_received, v_status
    FROM public.deals
    WHERE id = NEW.deal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Deal komisi tidak ditemukan';
    END IF;
    IF v_status <> 'CLOSED_WON' THEN
        RAISE EXCEPTION 'Penerimaan komisi hanya dapat dicatat untuk Deal CLOSED_WON';
    END IF;
    IF v_total IS NULL THEN
        RAISE EXCEPTION 'Komisi Deal belum dikonfigurasi';
    END IF;

    v_new_received := COALESCE(v_received, 0) + NEW.amount;
    IF v_new_received > v_total THEN
        RAISE EXCEPTION 'Penerimaan komisi melebihi total komisi';
    END IF;

    UPDATE public.deals
    SET commission_received_amount = v_new_received,
        developer_commission_status = CASE
            WHEN v_new_received = 0 THEN 'BELUM DITERIMA'
            WHEN v_new_received >= v_total THEN 'SUDAH DITERIMA'
            ELSE 'DITERIMA SEBAGIAN'
        END
    WHERE id = NEW.deal_id;

    INSERT INTO public.audit_logs (
        actor_user_id,
        actor_role,
        action_type,
        entity_table,
        entity_id,
        old_values,
        new_values,
        reason
    )
    VALUES (
        auth.uid(),
        COALESCE(app_security.get_current_user_role()::TEXT, 'SYSTEM_AUTOMATION'),
        'DEVELOPER_COMMISSION_RECEIPT_RECORDED',
        'developer_commission_receipts',
        NEW.id,
        jsonb_build_object(
            'commission_received_amount', v_received,
            'developer_commission_status', CASE
                WHEN COALESCE(v_received, 0) = 0 THEN 'BELUM DITERIMA'
                ELSE 'DITERIMA SEBAGIAN'
            END
        ),
        jsonb_build_object(
            'deal_id', NEW.deal_id,
            'amount', NEW.amount,
            'commission_received_amount', v_new_received,
            'developer_commission_status', CASE
                WHEN v_new_received >= v_total THEN 'SUDAH DITERIMA'
                ELSE 'DITERIMA SEBAGIAN'
            END
        ),
        NEW.notes
    );

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_developer_commission_receipt(
    p_deal_id UUID,
    p_amount NUMERIC,
    p_received_on DATE DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_transfer_reference VARCHAR DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
DECLARE
    v_receipt JSONB;
BEGIN
    IF app_security.get_current_user_role() <> 'ADMIN' THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat mencatat penerimaan komisi developer';
    END IF;
    IF p_amount IS NULL OR p_amount <= 0 THEN
        RAISE EXCEPTION 'Jumlah komisi diterima harus lebih besar dari nol';
    END IF;

    INSERT INTO public.developer_commission_receipts (
        deal_id, amount, recorded_by, received_on, notes, transfer_reference
    )
    VALUES (
        p_deal_id, p_amount, auth.uid(), p_received_on, p_notes, p_transfer_reference
    )
    RETURNING jsonb_build_object(
        'id', id,
        'deal_id', deal_id,
        'amount', amount,
        'recorded_by', recorded_by,
        'received_on', received_on,
        'notes', notes,
        'transfer_reference', transfer_reference,
        'created_at', created_at
    ) INTO v_receipt;

    RETURN v_receipt;
END;
$$;

CREATE OR REPLACE FUNCTION public.backfill_legacy_deal_commission(
    p_deal_id UUID,
    p_commission_rate NUMERIC
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
DECLARE
    v_deal public.deals%ROWTYPE;
    v_settings public.finance_settings%ROWTYPE;
    v_total NUMERIC(15,2);
    v_sales_amount NUMERIC(15,2);
    v_supervisor_amount NUMERIC(15,2);
    v_company_amount NUMERIC(15,2);
    v_company_rate NUMERIC(5,2);
    v_supervisor_id UUID;
    v_previous JSONB;
    v_new JSONB;
BEGIN
    IF app_security.get_current_user_role() <> 'ADMIN' THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat mengisi snapshot komisi Deal lama';
    END IF;
    IF p_commission_rate IS NULL OR p_commission_rate < 0 OR p_commission_rate > 100 THEN
        RAISE EXCEPTION 'Tarif komisi harus berada pada rentang 0 sampai 100 persen';
    END IF;

    SELECT * INTO v_deal
    FROM public.deals
    WHERE id = p_deal_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Deal tidak ditemukan';
    END IF;
    IF v_deal.sales_outcome_status <> 'CLOSED_WON' THEN
        RAISE EXCEPTION 'Snapshot hanya dapat diisi untuk Deal CLOSED_WON';
    END IF;
    IF v_deal.commission_total_snapshot IS NOT NULL THEN
        RAISE EXCEPTION 'Deal ini sudah memiliki snapshot komisi';
    END IF;

    SELECT * INTO v_settings
    FROM public.finance_settings
    WHERE id = TRUE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pengaturan pembagian komisi belum tersedia';
    END IF;

    v_company_rate := 100 - v_settings.sales_split_rate - v_settings.supervisor_split_rate;
    v_total := round(v_deal.final_deal_value * p_commission_rate / 100, 2);
    v_sales_amount := round(v_total * v_settings.sales_split_rate / 100, 2);
    v_supervisor_amount := round(v_total * v_settings.supervisor_split_rate / 100, 2);
    v_company_amount := v_total - v_sales_amount - v_supervisor_amount;

    SELECT tm.profile_id INTO v_supervisor_id
    FROM public.team_memberships AS tm
    JOIN public.profiles AS p ON p.id = tm.profile_id
    WHERE tm.team_id = v_deal.team_id
      AND tm.membership_role = 'TEAM_SUPERVISOR'
      AND tm.is_active = TRUE
      AND p.is_active = TRUE
    ORDER BY tm.joined_at DESC
    LIMIT 1;

    IF COALESCE(v_deal.commission_received_amount, 0) > v_total THEN
        RAISE EXCEPTION 'Penerimaan komisi lama melebihi total snapshot yang akan diisi';
    END IF;

    v_previous := jsonb_build_object(
        'commission_rate_snapshot', v_deal.commission_rate_snapshot,
        'commission_total_snapshot', v_deal.commission_total_snapshot,
        'commission_sales_id', v_deal.commission_sales_id,
        'commission_supervisor_id', v_deal.commission_supervisor_id
    );

    UPDATE public.deals
    SET commission_sales_id = v_deal.current_sales_id,
        commission_supervisor_id = v_supervisor_id,
        commission_rate_snapshot = p_commission_rate,
        commission_total_snapshot = v_total,
        sales_split_rate_snapshot = v_settings.sales_split_rate,
        supervisor_split_rate_snapshot = v_settings.supervisor_split_rate,
        company_split_rate_snapshot = v_company_rate,
        sales_commission_snapshot = v_sales_amount,
        supervisor_commission_snapshot = v_supervisor_amount,
        company_commission_snapshot = v_company_amount,
        developer_commission_status = CASE
            WHEN COALESCE(v_deal.commission_received_amount, 0) = 0 THEN 'BELUM DITERIMA'
            WHEN COALESCE(v_deal.commission_received_amount, 0) >= v_total THEN 'SUDAH DITERIMA'
            ELSE 'DITERIMA SEBAGIAN'
        END
    WHERE id = p_deal_id;

    v_new := jsonb_build_object(
        'commission_rate_snapshot', p_commission_rate,
        'commission_total_snapshot', v_total,
        'commission_sales_id', v_deal.current_sales_id,
        'commission_supervisor_id', v_supervisor_id,
        'sales_split_rate_snapshot', v_settings.sales_split_rate,
        'supervisor_split_rate_snapshot', v_settings.supervisor_split_rate,
        'company_split_rate_snapshot', v_company_rate,
        'sales_commission_snapshot', v_sales_amount,
        'supervisor_commission_snapshot', v_supervisor_amount,
        'company_commission_snapshot', v_company_amount
    );

    INSERT INTO public.deal_commission_backfill_audits (
        deal_id,
        actor_user_id,
        commission_rate,
        commission_total,
        sales_split_rate,
        supervisor_split_rate,
        company_split_rate,
        supervisor_id,
        previous_snapshot,
        new_snapshot
    )
    VALUES (
        p_deal_id,
        auth.uid(),
        p_commission_rate,
        v_total,
        v_settings.sales_split_rate,
        v_settings.supervisor_split_rate,
        v_company_rate,
        v_supervisor_id,
        v_previous,
        v_new
    );

    RETURN v_new;
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_project_commission_rate_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
BEGIN
    IF NEW.developer_commission_rate IS DISTINCT FROM OLD.developer_commission_rate THEN
        INSERT INTO public.project_commission_rate_histories (
            project_id, old_rate, new_rate, changed_by
        )
        VALUES (
            NEW.id, OLD.developer_commission_rate, NEW.developer_commission_rate, auth.uid()
        );
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_deal_commission ON public.deals;
CREATE TRIGGER trg_snapshot_deal_commission
BEFORE INSERT OR UPDATE OF sales_outcome_status ON public.deals
FOR EACH ROW
EXECUTE FUNCTION public.snapshot_deal_commission();

DROP TRIGGER IF EXISTS trg_apply_developer_commission_receipt
    ON public.developer_commission_receipts;
CREATE TRIGGER trg_apply_developer_commission_receipt
AFTER INSERT ON public.developer_commission_receipts
FOR EACH ROW
EXECUTE FUNCTION public.apply_developer_commission_receipt();

DROP TRIGGER IF EXISTS trg_audit_project_commission_rate_change
    ON public.property_projects;
CREATE TRIGGER trg_audit_project_commission_rate_change
AFTER UPDATE OF developer_commission_rate ON public.property_projects
FOR EACH ROW
EXECUTE FUNCTION public.audit_project_commission_rate_change();

-- ----------------------------------------------------------------------------
-- 5. RLS dan privilege: gaji/settings hanya Admin; komisi mengikuti Deal.
-- ----------------------------------------------------------------------------
ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_commission_rate_histories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.developer_commission_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.deal_commission_backfill_audits ENABLE ROW LEVEL SECURITY;

DO $migration$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'finance_settings'
          AND policyname = 'pol_finance_settings_admin'
    ) THEN
        EXECUTE $policy$
            CREATE POLICY pol_finance_settings_admin
            ON public.finance_settings FOR ALL TO authenticated
            USING (app_security.get_current_user_role() = 'ADMIN')
            WITH CHECK (app_security.get_current_user_role() = 'ADMIN')
        $policy$;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'project_commission_rate_histories'
          AND policyname = 'pol_project_commission_rate_histories_admin_select'
    ) THEN
        EXECUTE $policy$
            CREATE POLICY pol_project_commission_rate_histories_admin_select
            ON public.project_commission_rate_histories FOR SELECT TO authenticated
            USING (app_security.get_current_user_role() = 'ADMIN')
        $policy$;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'developer_commission_receipts'
          AND policyname = 'pol_developer_commission_receipts_select'
    ) THEN
        EXECUTE $policy$
            CREATE POLICY pol_developer_commission_receipts_select
            ON public.developer_commission_receipts FOR SELECT TO authenticated
            USING (
                app_security.get_current_user_role() = 'ADMIN'
                OR EXISTS (
                    SELECT 1
                    FROM public.deals AS d
                    WHERE d.id = developer_commission_receipts.deal_id
                      AND d.team_id = app_security.get_current_user_active_team_id()
                      AND (
                          app_security.get_current_user_role() = 'SUPERVISOR'
                          OR (
                              app_security.get_current_user_role() = 'SALES'
                              AND (
                                  d.current_sales_id = auth.uid()
                                  OR d.commission_sales_id = auth.uid()
                              )
                          )
                      )
                )
            )
        $policy$;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'developer_commission_receipts'
          AND policyname = 'pol_developer_commission_receipts_insert_admin'
    ) THEN
        EXECUTE $policy$
            CREATE POLICY pol_developer_commission_receipts_insert_admin
            ON public.developer_commission_receipts FOR INSERT TO authenticated
            WITH CHECK (
                app_security.get_current_user_role() = 'ADMIN'
                AND recorded_by = auth.uid()
            )
        $policy$;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'deal_commission_backfill_audits'
          AND policyname = 'pol_deal_commission_backfill_audits_admin_select'
    ) THEN
        EXECUTE $policy$
            CREATE POLICY pol_deal_commission_backfill_audits_admin_select
            ON public.deal_commission_backfill_audits FOR SELECT TO authenticated
            USING (app_security.get_current_user_role() = 'ADMIN')
        $policy$;
    END IF;
END;
$migration$;

REVOKE ALL ON public.finance_settings,
    public.project_commission_rate_histories,
    public.developer_commission_receipts,
    public.deal_commission_backfill_audits
FROM PUBLIC, anon;

GRANT SELECT, UPDATE ON public.finance_settings TO authenticated;
GRANT SELECT ON public.project_commission_rate_histories TO authenticated;
GRANT SELECT, INSERT ON public.developer_commission_receipts TO authenticated;
GRANT SELECT ON public.deal_commission_backfill_audits TO authenticated;
GRANT ALL ON public.finance_settings,
    public.project_commission_rate_histories,
    public.developer_commission_receipts,
    public.deal_commission_backfill_audits TO service_role;

GRANT EXECUTE ON FUNCTION public.record_developer_commission_receipt(
    UUID, NUMERIC, DATE, TEXT, VARCHAR
) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.backfill_legacy_deal_commission(UUID, NUMERIC)
    TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_developer_commission_receipt(
    UUID, NUMERIC, DATE, TEXT, VARCHAR
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.backfill_legacy_deal_commission(UUID, NUMERIC)
    FROM PUBLIC, anon;

-- Sales tetap dapat melihat Deal historis yang menjadi snapshot komisinya
-- meskipun current_sales_id kemudian berubah.
DROP POLICY IF EXISTS pol_deals_select ON public.deals;
CREATE POLICY pol_deals_select
ON public.deals FOR SELECT TO authenticated
USING (
    app_security.get_current_user_role() = 'ADMIN'
    OR (
        app_security.get_current_user_role() = 'SUPERVISOR'
        AND team_id = app_security.get_current_user_active_team_id()
    )
    OR (
        app_security.get_current_user_role() = 'SALES'
        AND team_id = app_security.get_current_user_active_team_id()
        AND (current_sales_id = auth.uid() OR commission_sales_id = auth.uid())
    )
);

COMMIT;
