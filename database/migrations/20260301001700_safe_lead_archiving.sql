BEGIN;

ALTER TABLE public.leads
  ADD COLUMN deleted_at TIMESTAMPTZ NULL,
  ADD COLUMN deleted_by UUID NULL REFERENCES public.profiles(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  ADD COLUMN deletion_reason TEXT NULL;

ALTER TABLE public.leads DROP CONSTRAINT uq_leads_phone;
CREATE UNIQUE INDEX uq_leads_phone_active
  ON public.leads(phone)
  WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.guard_active_lead_booking()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted_at TIMESTAMPTZ;
BEGIN
  SELECT l.deleted_at INTO v_deleted_at
  FROM public.leads AS l
  WHERE l.id = NEW.lead_id
  FOR UPDATE;

  IF NOT FOUND OR v_deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LEAD_ARCHIVED: Lead tidak aktif dan tidak dapat digunakan untuk Booking.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_active_lead_booking
BEFORE INSERT OR UPDATE OF lead_id ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.guard_active_lead_booking();

CREATE OR REPLACE FUNCTION public.rpc_soft_delete_lead(
  p_lead_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID := auth.uid();
  v_actor_role TEXT := app_security.get_current_user_role();
  v_actor_team_id UUID := app_security.get_current_user_active_team_id();
  v_lead RECORD;
  v_now TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF v_actor_id IS NULL OR v_actor_role NOT IN ('ADMIN', 'SALES') THEN
    RAISE EXCEPTION 'FORBIDDEN: Hanya Admin dan Sales yang dapat menghapus Lead.'
      USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'REASON_REQUIRED: Alasan penghapusan minimal 5 karakter.'
      USING ERRCODE = '22023';
  END IF;

  SELECT l.* INTO v_lead
  FROM public.leads AS l
  WHERE l.id = p_lead_id
  FOR UPDATE;

  IF NOT FOUND OR v_lead.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LEAD_NOT_FOUND: Lead tidak ditemukan atau sudah dihapus.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_actor_role = 'SALES'
     AND (v_lead.assigned_sales_id <> v_actor_id OR v_lead.team_id <> v_actor_team_id) THEN
    RAISE EXCEPTION 'LEAD_OWNERSHIP_DENIED: Sales hanya dapat menghapus Lead yang ditugaskan kepadanya.'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (SELECT 1 FROM public.bookings AS b WHERE b.lead_id = v_lead.id) THEN
    RAISE EXCEPTION 'LEAD_HAS_BOOKING: Lead sudah memiliki riwayat Booking/transaksi dan tidak dapat dihapus. Tandai sebagai CLOSED LOST atau hubungi Admin.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.leads
  SET deleted_at = v_now,
      deleted_by = v_actor_id,
      deletion_reason = trim(p_reason),
      updated_at = v_now
  WHERE id = v_lead.id;

  UPDATE public.follow_up_tasks
  SET status = 'CANCELLED',
      completion_notes = 'Otomatis dibatalkan karena Lead diarsipkan: ' || trim(p_reason),
      completed_at = v_now
  WHERE lead_id = v_lead.id
    AND status IN ('PENDING', 'OVERDUE');

  INSERT INTO public.audit_logs (
    actor_user_id, actor_role, action_type, entity_table, entity_id,
    old_values, new_values, reason, created_at
  ) VALUES (
    v_actor_id, v_actor_role, 'LEAD_ARCHIVED', 'leads', v_lead.id,
    jsonb_build_object('deleted_at', NULL),
    jsonb_build_object('deleted_at', v_now, 'deleted_by', v_actor_id),
    trim(p_reason), v_now
  );

  RETURN jsonb_build_object('lead_id', v_lead.id, 'deleted_at', v_now);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_soft_delete_lead(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_soft_delete_lead(UUID, TEXT) TO authenticated, service_role;

COMMIT;
