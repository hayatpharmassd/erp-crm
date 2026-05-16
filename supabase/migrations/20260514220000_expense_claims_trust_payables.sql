-- Expense claims (staff submit → accountant approves → AA marks paid),
-- debit expense account per line, GL posts only when appropriate,
-- payables: trust depositors + employee savings.

-- ----------------------------------------------------------------
-- 1. expense_status: paid (reimbursement executed by AA)
-- ----------------------------------------------------------------
ALTER TYPE public.expense_status ADD VALUE IF NOT EXISTS 'paid';

-- ----------------------------------------------------------------
-- 2. expenses — claim workflow + specific expense GL account
-- ----------------------------------------------------------------
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS entry_kind text NOT NULL DEFAULT 'direct'
    CHECK (entry_kind IN ('direct', 'claim'));

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS debit_account_id uuid REFERENCES public.accounts(id) ON DELETE SET NULL;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS paid_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.expenses.entry_kind IS
  'direct = operational expense entry; claim = staff expense claim (GL + cash movement when marked paid).';
COMMENT ON COLUMN public.expenses.debit_account_id IS
  'Expense GL account (e.g. Fuel). Falls back to system "Expense Account" when null.';

-- ----------------------------------------------------------------
-- 3. payables — informal trust deposits & employee savings
-- ----------------------------------------------------------------
ALTER TABLE public.payables
  ADD COLUMN IF NOT EXISTS payable_kind text NOT NULL DEFAULT 'supplier'
    CHECK (payable_kind IN ('supplier', 'trust_depositor', 'employee_savings'));

ALTER TABLE public.payables
  ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.payables.payable_kind IS
  'supplier = vendor bills; trust_depositor = informal savings held for individuals; employee_savings = withheld wages / internal staff savings (liability).';

-- ----------------------------------------------------------------
-- 4. Expense GL posting (idempotent; timing depends on entry_kind)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.post_expense_journal_once(p_exp public.expenses)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_expense_acct_id uuid;
  v_payment_acct_id uuid;
  v_cash_name       text;
  v_je_id           uuid;
  v_acct_type       public.account_type;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.journal_entries
     WHERE source_type = 'expense' AND source_id = p_exp.id
  ) THEN
    RETURN;
  END IF;

  -- Staff claims: recognize expense only when AA marks paid
  IF p_exp.entry_kind = 'claim' THEN
    IF p_exp.status <> 'paid' THEN
      RETURN;
    END IF;
  ELSE
    -- Direct entries: post when approved
    IF p_exp.status <> 'approved' THEN
      RETURN;
    END IF;
  END IF;

  v_expense_acct_id := p_exp.debit_account_id;
  IF v_expense_acct_id IS NOT NULL THEN
    SELECT type INTO v_acct_type FROM public.accounts WHERE id = v_expense_acct_id;
    IF v_acct_type IS DISTINCT FROM 'expense' THEN
      RAISE EXCEPTION 'debit_account_id must reference an expense-type account';
    END IF;
  ELSE
    SELECT id INTO v_expense_acct_id FROM public.accounts
     WHERE name = 'Expense Account' AND is_system = true LIMIT 1;
  END IF;

  IF v_expense_acct_id IS NULL THEN
    RAISE EXCEPTION 'No expense account configured for posting';
  END IF;

  v_payment_acct_id := p_exp.account_id;
  IF v_payment_acct_id IS NULL THEN
    v_cash_name := CASE WHEN p_exp.currency = 'SSP' THEN 'Cash (SSP)' ELSE 'Cash (USD)' END;
    SELECT id INTO v_payment_acct_id FROM public.accounts WHERE name = v_cash_name AND is_system = true LIMIT 1;
  END IF;

  IF v_payment_acct_id IS NULL THEN
    RAISE EXCEPTION 'No payment account for expense posting';
  END IF;

  INSERT INTO public.journal_entries (transaction_date, description, source_type, source_id, created_by)
    VALUES (COALESCE(p_exp.date, CURRENT_DATE), p_exp.description, 'expense', p_exp.id, p_exp.submitted_by)
    RETURNING id INTO v_je_id;

  INSERT INTO public.journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, v_expense_acct_id, p_exp.amount, 0, p_exp.description, p_exp.currency::text);

  INSERT INTO public.journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, v_payment_acct_id, 0, p_exp.amount, p_exp.description, p_exp.currency::text);

  UPDATE public.accounts SET balance = balance + p_exp.amount WHERE id = v_expense_acct_id;
  UPDATE public.accounts SET balance = balance - p_exp.amount WHERE id = v_payment_acct_id;
END;
$$;

CREATE OR REPLACE FUNCTION private.trg_expense_journal()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM private.post_expense_journal_once(NEW);
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    PERFORM private.post_expense_journal_once(NEW);
    RETURN NEW;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS post_journal_entry ON public.expenses;
CREATE TRIGGER post_journal_entry
  AFTER INSERT OR UPDATE OF status, entry_kind, amount, currency, account_id, debit_account_id, description, date
  ON public.expenses
  FOR EACH ROW
  WHEN (NEW.deleted_at IS NULL)
  EXECUTE FUNCTION private.trg_expense_journal();

-- ----------------------------------------------------------------
-- 5. RLS — expenses
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "read_roles_select" ON public.expenses;
CREATE POLICY "read_roles_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    submitted_by = auth.uid()
    OR public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'accounting_assistant', 'operations_manager',
      'admin', 'wholesale_manager', 'cashier', 'pos_attendant'
    )
  );

DROP POLICY IF EXISTS "asst_insert" ON public.expenses;
CREATE POLICY "asst_insert" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_app_role() = 'accounting_assistant'
    AND COALESCE(entry_kind, 'direct') <> 'claim'
  );

CREATE POLICY "staff_expense_claim_insert" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    entry_kind = 'claim'
    AND status = 'pending_approval'
    AND submitted_by = auth.uid()
    AND public.get_app_role() IN (
      'pos_attendant', 'cashier', 'wholesale_manager', 'operations_manager',
      'accounting_assistant', 'ceo'
    )
  );

DROP POLICY IF EXISTS "asst_update" ON public.expenses;
CREATE POLICY "asst_update" ON public.expenses
  FOR UPDATE TO authenticated
  USING (
    public.get_app_role() = 'accounting_assistant'
    AND NOT (COALESCE(entry_kind, 'direct') = 'claim' AND status = 'pending_approval')
  )
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "accountant_expense_update" ON public.expenses
  FOR UPDATE TO authenticated
  USING (public.get_app_role() IN ('accountant', 'admin'))
  WITH CHECK (public.get_app_role() IN ('accountant', 'admin'));

CREATE POLICY "aa_expense_claim_mark_paid" ON public.expenses
  FOR UPDATE TO authenticated
  USING (
    public.get_app_role() IN ('accounting_assistant', 'admin')
    AND entry_kind = 'claim'
    AND status = 'approved'
  )
  WITH CHECK (
    public.get_app_role() IN ('accounting_assistant', 'admin')
    AND entry_kind = 'claim'
    AND status = 'paid'
  );

-- ----------------------------------------------------------------
-- 6. Payables — read access for wholesale managers (trust / savings visibility)
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "read_roles_select" ON public.payables;
CREATE POLICY "read_roles_select" ON public.payables
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant', 'auditor', 'ceo', 'accounting_assistant', 'operations_manager',
    'wholesale_manager', 'admin'
  ));

-- ----------------------------------------------------------------
-- 7. Cashbook insert — accountant can post cash-out when approving expenses
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "write_roles_insert" ON public.cashbook_entries;
CREATE POLICY "write_roles_insert" ON public.cashbook_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN (
    'cashier', 'accounting_assistant', 'wholesale_manager',
    'accountant', 'admin'
  ));
