-- Reduce custody_balances when AA:
--   (a) transfers out of a system cash account (Cash (USD) / Cash (SSP))
--   (b) marks an expense claim as paid
-- Both are atomic inside SECURITY DEFINER functions so RLS on custody_balances
-- does not block the update.

-- ----------------------------------------------------------------
-- 1. Updated private.transfer_funds — reduce custody on cash-out
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.transfer_funds(
  from_id  uuid,
  to_id    uuid,
  amount   numeric,
  currency text,
  rate     numeric DEFAULT 1
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role    app_role;
  v_from    public.accounts%ROWTYPE;
  v_to      public.accounts%ROWTYPE;
  v_to_amt  numeric;
  v_xfer_id uuid;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF amount <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be positive';
  END IF;
  IF from_id = to_id THEN
    RAISE EXCEPTION 'Source and destination accounts must differ';
  END IF;

  IF from_id < to_id THEN
    SELECT * INTO v_from FROM public.accounts WHERE id = from_id FOR UPDATE;
    SELECT * INTO v_to   FROM public.accounts WHERE id = to_id   FOR UPDATE;
  ELSE
    SELECT * INTO v_to   FROM public.accounts WHERE id = to_id   FOR UPDATE;
    SELECT * INTO v_from FROM public.accounts WHERE id = from_id FOR UPDATE;
  END IF;

  IF v_from.id IS NULL THEN RAISE EXCEPTION 'Source account % not found', from_id; END IF;
  IF v_to.id   IS NULL THEN RAISE EXCEPTION 'Destination account % not found', to_id; END IF;

  v_to_amt := CASE
    WHEN v_from.currency = 'USD' AND v_to.currency = 'SSP' THEN amount * rate
    WHEN v_from.currency = 'SSP' AND v_to.currency = 'USD' THEN amount / NULLIF(rate, 0)
    ELSE amount
  END;

  UPDATE public.accounts SET balance = balance - amount   WHERE id = from_id;
  UPDATE public.accounts SET balance = balance + v_to_amt WHERE id = to_id;

  -- Reduce AA's physical cash in hand when moving from a system cash account
  IF v_from.is_system AND v_from.name IN ('Cash (USD)', 'Cash (SSP)') THEN
    UPDATE public.custody_balances
       SET balance      = GREATEST(0, balance - amount),
           last_updated = now()
     WHERE profile_id = auth.uid()
       AND currency    = v_from.currency::text;
  END IF;

  INSERT INTO public.transfers (
    from_account_id, to_account_id, amount, currency,
    exchange_rate_used, created_by
  ) VALUES (
    from_id, to_id, amount, currency::public.currency,
    CASE WHEN v_from.currency <> v_to.currency THEN rate ELSE NULL END,
    auth.uid()
  )
  RETURNING id INTO v_xfer_id;

  RETURN v_xfer_id;
END;
$$;

REVOKE ALL ON FUNCTION private.transfer_funds(uuid, uuid, numeric, text, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.transfer_funds(uuid, uuid, numeric, text, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION private.transfer_funds(uuid, uuid, numeric, text, numeric) TO authenticated;

-- ----------------------------------------------------------------
-- 2. New private.mark_expense_claim_paid — atomic pay + custody
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mark_expense_claim_paid(
  p_expense_id        uuid,
  p_payment_account_id uuid DEFAULT NULL
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role     app_role;
  v_exp      public.expenses%ROWTYPE;
  v_ledger   text;
  v_bal_next numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot mark expense claims paid', v_role;
  END IF;

  SELECT * INTO v_exp FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF v_exp.id IS NULL THEN
    RAISE EXCEPTION 'Expense % not found', p_expense_id;
  END IF;
  IF v_exp.entry_kind <> 'claim' THEN
    RAISE EXCEPTION 'Only staff expense claims can be marked paid';
  END IF;
  IF v_exp.status <> 'approved' THEN
    RAISE EXCEPTION 'Expense must be in approved status (current: %)', v_exp.status;
  END IF;

  -- Mark the expense paid
  UPDATE public.expenses
     SET status     = 'paid',
         paid_at    = now(),
         paid_by    = auth.uid(),
         account_id = COALESCE(p_payment_account_id, v_exp.account_id)
   WHERE id = p_expense_id;

  -- Insert cashbook cash-out entry
  v_ledger := CASE WHEN v_exp.currency = 'USD' THEN 'cash_usd' ELSE 'cash_ssp' END;
  SELECT public.get_next_ledger_balance(v_ledger, COALESCE(v_exp.date, CURRENT_DATE), 0, v_exp.amount)
    INTO v_bal_next;

  INSERT INTO public.cashbook_entries (
    ledger_type, date, description,
    amount_in, amount_out, balance,
    source, source_id, created_by
  ) VALUES (
    v_ledger,
    COALESCE(v_exp.date, CURRENT_DATE),
    'Expense claim paid: ' || v_exp.description,
    0,
    v_exp.amount,
    v_bal_next,
    'expense',
    p_expense_id,
    auth.uid()
  );

  -- Reduce AA's physical cash in hand
  UPDATE public.custody_balances
     SET balance      = GREATEST(0, balance - v_exp.amount),
         last_updated = now()
   WHERE profile_id = auth.uid()
     AND currency    = v_exp.currency::text;
END;
$$;

REVOKE ALL ON FUNCTION private.mark_expense_claim_paid(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.mark_expense_claim_paid(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION private.mark_expense_claim_paid(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------
-- 3. Public SECURITY INVOKER wrapper
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_expense_claim_paid(
  p_expense_id         uuid,
  p_payment_account_id uuid DEFAULT NULL
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.mark_expense_claim_paid(p_expense_id, p_payment_account_id);
END;
$$;

REVOKE ALL ON FUNCTION public.mark_expense_claim_paid(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_expense_claim_paid(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.mark_expense_claim_paid(uuid, uuid) TO authenticated;
