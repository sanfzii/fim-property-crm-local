-- Memastikan Deal CLOSED_WON tanpa rate developer selalu terlihat jelas sebagai
-- BELUM DIKONFIGURASI, termasuk pada database lokal yang sudah memiliki objek
-- finance dari migration sebelumnya.

BEGIN;

CREATE OR REPLACE FUNCTION public.mark_unconfigured_deal_commission()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
DECLARE
    v_rate NUMERIC(5,2);
BEGIN
    IF NEW.sales_outcome_status = 'CLOSED_WON'
       AND NEW.commission_total_snapshot IS NULL THEN
        SELECT pp.developer_commission_rate
        INTO v_rate
        FROM public.units AS u
        INNER JOIN public.property_projects AS pp ON pp.id = u.project_id
        WHERE u.id = NEW.unit_id;

        IF v_rate IS NULL THEN
            NEW.developer_commission_status := 'BELUM DIKONFIGURASI';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_z_mark_unconfigured_deal_commission ON public.deals;
CREATE TRIGGER trg_z_mark_unconfigured_deal_commission
BEFORE INSERT OR UPDATE OF sales_outcome_status ON public.deals
FOR EACH ROW
EXECUTE FUNCTION public.mark_unconfigured_deal_commission();

REVOKE ALL ON FUNCTION public.mark_unconfigured_deal_commission() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_unconfigured_deal_commission() TO authenticated, service_role;

COMMIT;
