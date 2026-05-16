-- When an accounting assistant or admin posts a physical cashbook OUT (cash_usd / cash_ssp),
-- reduce their custody_balances by the same amount — money left their hands.
-- Skips sources already paired with explicit custody updates elsewhere.

-- ----------------------------------------------------------------
-- 1. Allow 'payable' as cashbook source (vendor payment from till)
-- ----------------------------------------------------------------
ALTER TABLE public.cashbook_entries
  DROP CONSTRAINT IF EXISTS cashbook_entries_source_check;

ALTER TABLE public.cashbook_entries
  ADD CONSTRAINT cashbook_entries_source_check
  CHECK (source IN (
    'manual',
    'expense',
    'collection',
    'transfer',
    'payroll',
    'custody',
    'invoice',
    'ssp_exchange',
    'correction',
    'payable',
    'petty_cash'
  ));

-- ----------------------------------------------------------------
-- 2. Trigger: custody ↓ on cash OUT for AA / admin posters
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_cashbook_after_insert_reduce_aa_custody()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role app_role;
  v_cur  text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RETURN NEW;
  END IF;
  IF NEW.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.amount_out IS NULL OR NEW.amount_out <= 0 THEN
    RETURN NEW;
  END IF;
  IF NEW.ledger_type NOT IN ('cash_usd', 'cash_ssp') THEN
    RETURN NEW;
  END IF;
  IF NEW.created_by IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = NEW.created_by;
  IF v_role IS NULL OR v_role NOT IN ('accounting_assistant', 'admin') THEN
    RETURN NEW;
  END IF;

  -- transfer_funds already reduced custody when debiting system Cash (USD)/(SSP)
  IF NEW.source = 'transfer' THEN
    RETURN NEW;
  END IF;

  -- perform_ssp_exchange already adjusted custody_balances before cashbook lines
  IF NEW.source = 'ssp_exchange' THEN
    RETURN NEW;
  END IF;

  -- Payroll / invoice / correction flows are not modeled as AA physical wallet here
  IF NEW.source IN ('payroll', 'invoice', 'correction') THEN
    RETURN NEW;
  END IF;

  v_cur := CASE WHEN NEW.ledger_type = 'cash_usd' THEN 'USD' ELSE 'SSP' END;

  UPDATE public.custody_balances
     SET balance      = GREATEST(0, balance - NEW.amount_out),
         last_updated = now()
   WHERE profile_id = NEW.created_by
     AND currency    = v_cur;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cashbook_reduce_aa_custody_on_out ON public.cashbook_entries;
CREATE TRIGGER cashbook_reduce_aa_custody_on_out
  AFTER INSERT ON public.cashbook_entries
  FOR EACH ROW
  EXECUTE FUNCTION private.trg_cashbook_after_insert_reduce_aa_custody();

COMMENT ON FUNCTION private.trg_cashbook_after_insert_reduce_aa_custody() IS
  'Decrements custody_balances for the poster when AA/admin records cash_usd/cash_ssp amount_out, except sources handled elsewhere (transfer, ssp_exchange, payroll, invoice, correction).';

-- ----------------------------------------------------------------
-- 3. mark_expense_claim_paid — custody now handled by trigger on cashbook insert
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mark_expense_claim_paid(
  p_expense_id         uuid,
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

  UPDATE public.expenses
     SET status     = 'paid',
         paid_at    = now(),
         paid_by    = auth.uid(),
         account_id = COALESCE(p_payment_account_id, v_exp.account_id)
   WHERE id = p_expense_id;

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
END;
$$;
