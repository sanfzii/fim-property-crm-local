BEGIN;

ALTER TABLE public.deal_status_histories
  DROP CONSTRAINT chk_deal_status_histories_dim,
  ADD CONSTRAINT chk_deal_status_histories_dim CHECK (
    changed_dimension IN (
      'SALES_OUTCOME', 'CONTRACT_STATUS', 'PAYMENT_SETTLEMENT', 'CONTRACT_VERIFICATION'
    )
  );

COMMIT;
