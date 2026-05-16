-- Expense claim workflow: staff submit (no payment/GL), approvers set expense GL,
-- AA pays from a specific asset account.

-- ----------------------------------------------------------------
-- 1. Read policy — staff see only their rows; finance roles see all
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "read_roles_select" ON public.expenses;
CREATE POLICY "read_roles_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    submitted_by = auth.uid()
    OR public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'accounting_assistant', 'admin'
    )
  );

-- ----------------------------------------------------------------
-- 2. Claim insert — operational staff only; no payment or GL on insert
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "staff_expense_claim_insert" ON public.expenses;
CREATE POLICY "staff_expense_claim_insert" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    entry_kind = 'claim'
    AND status = 'pending_approval'
    AND submitted_by = auth.uid()
    AND account_id IS NULL
    AND debit_account_id IS NULL
    AND public.get_app_role() IN (
      'pos_attendant', 'cashier', 'wholesale_manager', 'operations_manager'
    )
  );

-- ----------------------------------------------------------------
-- 3. Approve / reject — accountant, admin, CEO
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "accountant_expense_update" ON public.expenses;
CREATE POLICY "accountant_expense_update" ON public.expenses
  FOR UPDATE TO authenticated
  USING (public.get_app_role() IN ('accountant', 'admin', 'ceo'))
  WITH CHECK (
    public.get_app_role() IN ('accountant', 'admin', 'ceo')
    AND (
      COALESCE(entry_kind, 'direct') <> 'claim'
      OR status IS DISTINCT FROM 'approved'
      OR debit_account_id IS NOT NULL
    )
  );

-- ----------------------------------------------------------------
-- 4. Mark paid — accounting assistant only (RLS; RPC enforces too)
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "aa_expense_claim_mark_paid" ON public.expenses;
CREATE POLICY "aa_expense_claim_mark_paid" ON public.expenses
  FOR UPDATE TO authenticated
  USING (
    public.get_app_role() = 'accounting_assistant'
    AND entry_kind = 'claim'
    AND status = 'approved'
  )
  WITH CHECK (
    public.get_app_role() = 'accounting_assistant'
    AND entry_kind = 'claim'
    AND status = 'paid'
  );

-- ----------------------------------------------------------------
-- 5. approve_expense_claim — set expense GL + approved status
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.approve_expense_claim(
  p_expense_id       uuid,
  p_debit_account_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role      app_role;
  v_exp       public.expenses%ROWTYPE;
  v_acct_type public.account_type;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin', 'ceo') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot approve expense claims', v_role;
  END IF;

  IF p_debit_account_id IS NULL THEN
    RAISE EXCEPTION 'Expense GL account is required';
  END IF;

  SELECT type INTO v_acct_type FROM public.accounts WHERE id = p_debit_account_id AND is_active = true;
  IF v_acct_type IS DISTINCT FROM 'expense' THEN
    RAISE EXCEPTION 'debit_account_id must reference an active expense-type account';
  END IF;

  SELECT * INTO v_exp FROM public.expenses WHERE id = p_expense_id FOR UPDATE;
  IF v_exp.id IS NULL THEN
    RAISE EXCEPTION 'Expense % not found', p_expense_id;
  END IF;
  IF v_exp.entry_kind <> 'claim' THEN
    RAISE EXCEPTION 'Only staff expense claims use approve_expense_claim';
  END IF;
  IF v_exp.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Claim must be pending approval (current: %)', v_exp.status;
  END IF;

  UPDATE public.expenses
     SET status           = 'approved',
         approved_at      = now(),
         approved_by      = auth.uid(),
         debit_account_id = p_debit_account_id,
         account_id       = NULL
   WHERE id = p_expense_id;
END;
$$;

REVOKE ALL ON FUNCTION private.approve_expense_claim(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.approve_expense_claim(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION private.approve_expense_claim(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_expense_claim(
  p_expense_id       uuid,
  p_debit_account_id uuid
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.approve_expense_claim(p_expense_id, p_debit_account_id);
END;
$$;

REVOKE ALL ON FUNCTION public.approve_expense_claim(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_expense_claim(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.approve_expense_claim(uuid, uuid) TO authenticated;

-- ----------------------------------------------------------------
-- 6. mark_expense_claim_paid — AA only; payment account required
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
  v_pay_type public.account_type;
  v_pay_cur  text;
  v_pay_act  boolean;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role <> 'accounting_assistant' THEN
    RAISE EXCEPTION 'Permission denied: only the accounting assistant can mark expense claims paid';
  END IF;

  IF p_payment_account_id IS NULL THEN
    RAISE EXCEPTION 'Payment account is required';
  END IF;

  SELECT type, currency::text, is_active
    INTO v_pay_type, v_pay_cur, v_pay_act
    FROM public.accounts
   WHERE id = p_payment_account_id;

  IF v_pay_type IS NULL THEN
    RAISE EXCEPTION 'Payment account not found';
  END IF;
  IF NOT v_pay_act THEN
    RAISE EXCEPTION 'Payment account is inactive';
  END IF;
  IF v_pay_type <> 'asset' THEN
    RAISE EXCEPTION 'Payment account must be an asset account';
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
  IF v_exp.debit_account_id IS NULL THEN
    RAISE EXCEPTION 'Claim must have an expense GL account assigned before payment';
  END IF;
  IF v_pay_cur IS DISTINCT FROM v_exp.currency::text THEN
    RAISE EXCEPTION 'Payment account currency (%) must match claim currency (%)', v_pay_cur, v_exp.currency;
  END IF;

  UPDATE public.expenses
     SET status     = 'paid',
         paid_at    = now(),
         paid_by    = auth.uid(),
         account_id = p_payment_account_id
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
