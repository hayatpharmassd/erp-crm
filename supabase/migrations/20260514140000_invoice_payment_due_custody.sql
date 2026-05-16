-- 1) receive_cash_from_erp: optional custody-only path (cashbook already written elsewhere, e.g. apply_invoice_payment)
DROP FUNCTION IF EXISTS public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric);

CREATE OR REPLACE FUNCTION public.receive_cash_from_erp(
  p_profile_id       uuid,
  p_amount_usd       numeric,
  p_amount_ssp       numeric,
  p_collection_date  date,
  p_forex_rate       numeric DEFAULT 1,
  p_skip_cashbook    boolean DEFAULT false
)
  RETURNS numeric
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role        app_role;
  v_new_balance numeric := 0;
  v_bal_next    numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF p_amount_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'USD', p_amount_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_usd,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

    IF NOT p_skip_cashbook THEN
      SELECT get_next_ledger_balance('cash_usd', p_collection_date, p_amount_usd, 0) INTO v_bal_next;
      INSERT INTO cashbook_entries (
        ledger_type, date, description,
        amount_in, amount_out, balance,
        source, created_by
      ) VALUES (
        'cash_usd', p_collection_date, 'Cash received from ERP/sales',
        p_amount_usd, 0, v_bal_next,
        'custody', auth.uid()
      );
    END IF;
  END IF;

  IF p_amount_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'SSP', p_amount_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_ssp,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

    IF NOT p_skip_cashbook THEN
      SELECT get_next_ledger_balance('cash_ssp', p_collection_date, p_amount_ssp, 0) INTO v_bal_next;
      INSERT INTO cashbook_entries (
        ledger_type, date, description,
        amount_in, amount_out, balance,
        forex_rate_used,
        source, created_by
      ) VALUES (
        'cash_ssp', p_collection_date, 'Cash received from ERP/sales (SSP)',
        p_amount_ssp, 0, v_bal_next,
        p_forex_rate,
        'custody', auth.uid()
      );
    END IF;
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN currency = 'USD' THEN balance
         ELSE balance / NULLIF(p_forex_rate, 0)
    END), 0)
    INTO v_new_balance
    FROM custody_balances
   WHERE profile_id = p_profile_id;

  RETURN v_new_balance;
END;
$$;

REVOKE ALL ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) TO authenticated;

-- 2) Link due_collections ↔ invoice_payments (one recon row per payment)
ALTER TABLE public.due_collections
  ADD COLUMN IF NOT EXISTS invoice_payment_id uuid REFERENCES public.invoice_payments(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.due_collections.invoice_payment_id IS
  'When set, this row was auto-created from an invoice payment for WM / collections reconciliation.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_due_collections_one_per_invoice_payment
  ON public.due_collections(invoice_payment_id)
  WHERE invoice_payment_id IS NOT NULL AND deleted_at IS NULL;

-- 3) After each payment line insert, create at most one due_collections row for that payment
CREATE OR REPLACE FUNCTION private.trg_invoice_payment_line_sync_due_collection()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_payment   public.invoice_payments%ROWTYPE;
  v_cust_id   uuid;
  v_cust_name text;
  v_role      public.app_role;
BEGIN
  SELECT * INTO v_payment FROM public.invoice_payments WHERE id = NEW.payment_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_payment.collected_by IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.due_collections
     WHERE invoice_payment_id = NEW.payment_id
       AND deleted_at IS NULL
  ) THEN
    RETURN NEW;
  END IF;

  SELECT i.customer_id, c.name
    INTO v_cust_id, v_cust_name
    FROM public.invoices i
    JOIN public.customers c ON c.id = i.customer_id
   WHERE i.id = NEW.invoice_id;

  IF v_cust_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT p.app_role INTO v_role FROM public.profiles p WHERE p.id = v_payment.collected_by;

  INSERT INTO public.due_collections (
    date,
    customer_name,
    customer_id,
    amount_usd,
    amount_ssp,
    outstanding_usd,
    collected_by,
    collector_role,
    collection_type,
    status,
    notes,
    invoice_payment_id
  ) VALUES (
    v_payment.payment_date,
    v_cust_name,
    v_cust_id,
    v_payment.total_amount_usd,
    v_payment.total_amount_ssp,
    0,
    v_payment.collected_by,
    v_role,
    'invoice_payment',
    'received',
    'Auto-linked from invoice payment',
    v_payment.id
  );

  RETURN NEW;
EXCEPTION
  WHEN unique_violation THEN
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS invoice_payment_line_sync_due_collection ON public.invoice_payment_lines;
CREATE TRIGGER invoice_payment_line_sync_due_collection
  AFTER INSERT ON public.invoice_payment_lines
  FOR EACH ROW
  EXECUTE FUNCTION private.trg_invoice_payment_line_sync_due_collection();
