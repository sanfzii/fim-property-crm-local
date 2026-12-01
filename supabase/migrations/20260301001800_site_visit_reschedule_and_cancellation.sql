BEGIN;

ALTER TABLE public.site_visits
  ADD COLUMN reschedule_history JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN cancellation_reason TEXT NULL,
  ADD COLUMN cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN cancelled_by UUID NULL REFERENCES public.profiles(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE public.site_visits
  ADD CONSTRAINT chk_site_visits_reschedule_history_array
    CHECK (jsonb_typeof(reschedule_history) = 'array');

COMMIT;
