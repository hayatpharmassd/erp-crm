-- =============================================================
-- Migration: 014_double_entry.sql
-- Purpose:   Double-entry bookkeeping — journal_entries,
--            journal_lines, post_to_account(), trigger-based
--            auto-posting, and financial reporting views.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. New system accounts
-- ----------------------------------------------------------------
INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Sales Revenue (USD)', 'revenue', 'USD', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Sales Revenue (USD)' AND is_system = true);

INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Sales Revenue (SSP)', 'revenue', 'SSP', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Sales Revenue (SSP)' AND is_system = true);

INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Wages & Salaries', 'expense', 'USD', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Wages & Salaries' AND is_system = true);

-- ----------------------------------------------------------------
-- 2. journal_entries
-- ----------------------------------------------------------------
CREATE TABLE public.journal_entries (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_date date        NOT NULL,
  description      text        NOT NULL,
  source_type      text        NOT NULL,
  source_id        uuid,
  created_by       uuid        REFERENCES public.profiles(id),
  created_at       timestamptz DEFAULT now()
);

ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 3. journal_lines
-- ----------------------------------------------------------------
CREATE TABLE public.journal_lines (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id uuid        NOT NULL REFERENCES public.journal_entries(id),
  account_id       uuid        NOT NULL REFERENCES public.accounts(id),
  debit            numeric     NOT NULL DEFAULT 0,
  credit           numeric     NOT NULL DEFAULT 0,
  description      text,
  currency         text        DEFAULT 'USD'
);

ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 4. RLS — journal_entries and journal_lines
--    SELECT only for read-access roles; INSERT is via SECURITY DEFINER
--    functions and trigger functions that bypass RLS as owner.
-- ----------------------------------------------------------------
CREATE POLICY "read_roles_select" ON public.journal_entries
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','admin'
  ));

CREATE POLICY "read_roles_select" ON public.journal_lines
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','admin'
  ));

-- ----------------------------------------------------------------
-- 5. post_to_account()
--    Atomic balance update. Called from trigger functions and
--    SECURITY DEFINER RPCs. Not callable directly by clients.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.post_to_account(
  p_account_id uuid,
  p_amount     numeric,
  p_direction  text   -- 'add' | 'subtract'
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  IF p_direction = 'add' THEN
    UPDATE accounts SET balance = balance + p_amount WHERE id = p_account_id;
  ELSIF p_direction = 'subtract' THEN
    UPDATE accounts SET balance = balance - p_amount WHERE id = p_account_id;
  ELSE
    RAISE EXCEPTION 'post_to_account: invalid direction "%"', p_direction;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.post_to_account(uuid, numeric, text) FROM PUBLIC;

-- ----------------------------------------------------------------
-- 6. Trigger: expenses AFTER INSERT → DR Expense Account, CR payment account
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_expense_journal()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_expense_acct_id uuid;
  v_payment_acct_id uuid;
  v_cash_name       text;
  v_je_id           uuid;
BEGIN
  SELECT id INTO v_expense_acct_id
    FROM accounts WHERE name = 'Expense Account' AND is_system = true LIMIT 1;

  v_payment_acct_id := NEW.account_id;
  IF v_payment_acct_id IS NULL THEN
    v_cash_name := CASE WHEN NEW.currency = 'SSP' THEN 'Cash (SSP)' ELSE 'Cash (USD)' END;
    SELECT id INTO v_payment_acct_id FROM accounts WHERE name = v_cash_name AND is_system = true LIMIT 1;
  END IF;

  INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
    VALUES (COALESCE(NEW.date, CURRENT_DATE), NEW.description, 'expense', NEW.id, NEW.submitted_by)
    RETURNING id INTO v_je_id;

  -- DR Expense Account
  INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, v_expense_acct_id, NEW.amount, 0, NEW.description, NEW.currency::text);

  -- CR payment account
  INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, v_payment_acct_id, 0, NEW.amount, NEW.description, NEW.currency::text);

  -- Update balances: expense account up, payment account down
  UPDATE accounts SET balance = balance + NEW.amount WHERE id = v_expense_acct_id;
  UPDATE accounts SET balance = balance - NEW.amount WHERE id = v_payment_acct_id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER post_journal_entry
  AFTER INSERT ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION private.trg_expense_journal();

-- ----------------------------------------------------------------
-- 7. Trigger: daily_collections AFTER INSERT → DR Cash, CR Sales Revenue
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_collection_journal()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_cash_usd_id uuid;
  v_cash_ssp_id uuid;
  v_rev_usd_id  uuid;
  v_rev_ssp_id  uuid;
  v_je_id       uuid;
BEGIN
  IF COALESCE(NEW.submitted_usd, 0) <= 0 AND COALESCE(NEW.submitted_ssp, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_cash_usd_id FROM accounts WHERE name = 'Cash (USD)' AND is_system = true LIMIT 1;
  SELECT id INTO v_cash_ssp_id FROM accounts WHERE name = 'Cash (SSP)' AND is_system = true LIMIT 1;
  SELECT id INTO v_rev_usd_id  FROM accounts WHERE name = 'Sales Revenue (USD)' AND is_system = true LIMIT 1;
  SELECT id INTO v_rev_ssp_id  FROM accounts WHERE name = 'Sales Revenue (SSP)' AND is_system = true LIMIT 1;

  INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
    VALUES (NEW.date, 'Daily collection', 'collection', NEW.id, NEW.submitted_by)
    RETURNING id INTO v_je_id;

  IF COALESCE(NEW.submitted_usd, 0) > 0 THEN
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_usd_id, NEW.submitted_usd, 0, 'Cash received (USD)', 'USD');
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_rev_usd_id, 0, NEW.submitted_usd, 'Sales revenue (USD)', 'USD');
    UPDATE accounts SET balance = balance + NEW.submitted_usd WHERE id = v_cash_usd_id;
    UPDATE accounts SET balance = balance + NEW.submitted_usd WHERE id = v_rev_usd_id;
  END IF;

  IF COALESCE(NEW.submitted_ssp, 0) > 0 THEN
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_ssp_id, NEW.submitted_ssp, 0, 'Cash received (SSP)', 'SSP');
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_rev_ssp_id, 0, NEW.submitted_ssp, 'Sales revenue (SSP)', 'SSP');
    UPDATE accounts SET balance = balance + NEW.submitted_ssp WHERE id = v_cash_ssp_id;
    UPDATE accounts SET balance = balance + NEW.submitted_ssp WHERE id = v_rev_ssp_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER post_journal_entry
  AFTER INSERT ON public.daily_collections
  FOR EACH ROW EXECUTE FUNCTION private.trg_collection_journal();

-- ----------------------------------------------------------------
-- 8. transfer_funds() — adds journal entry (balances already updated)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_funds(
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
  v_from    public.accounts%ROWTYPE;
  v_to      public.accounts%ROWTYPE;
  v_to_amt  numeric;
  v_xfer_id uuid;
  v_je_id   uuid;
  v_role    app_role;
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

  INSERT INTO public.transfers (
    from_account_id, to_account_id, amount, currency,
    exchange_rate_used, created_by
  ) VALUES (
    from_id, to_id, amount, currency::public.currency,
    CASE WHEN v_from.currency <> v_to.currency THEN rate ELSE NULL END,
    auth.uid()
  )
  RETURNING id INTO v_xfer_id;

  INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
    VALUES (CURRENT_DATE, 'Transfer: ' || v_from.name || ' → ' || v_to.name,
            'transfer', v_xfer_id, auth.uid())
    RETURNING id INTO v_je_id;

  INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, to_id, v_to_amt, 0, 'Transfer in', v_to.currency::text);

  INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, from_id, 0, amount, 'Transfer out', v_from.currency::text);

  RETURN v_xfer_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.transfer_funds(uuid,uuid,numeric,text,numeric) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.transfer_funds(uuid,uuid,numeric,text,numeric) TO authenticated;

-- ----------------------------------------------------------------
-- 9. run_payroll() — adds journal entry: DR Wages & Salaries, CR Payroll Account
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_payroll(
  month_label text,
  run_by_id   uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_run_id          uuid;
  v_payroll_acct_id uuid;
  v_wages_acct_id   uuid;
  v_total_usd       numeric := 0;
  v_total_ssp       numeric := 0;
  v_emp             public.employees%ROWTYPE;
  v_net_usd         numeric;
  v_net_ssp         numeric;
  v_je_id           uuid;
  v_role            app_role;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT id INTO v_payroll_acct_id FROM public.accounts WHERE name = 'Payroll Account' AND is_system = true LIMIT 1;
  SELECT id INTO v_wages_acct_id   FROM public.accounts WHERE name = 'Wages & Salaries'  AND is_system = true LIMIT 1;

  IF v_payroll_acct_id IS NULL THEN
    RAISE EXCEPTION 'System account "Payroll Account" not found';
  END IF;

  INSERT INTO public.payroll_runs (month_label, status, run_by, total_amount_usd, total_amount_ssp)
  VALUES (month_label, 'draft', run_by_id, 0, 0)
  RETURNING id INTO v_run_id;

  FOR v_emp IN SELECT * FROM public.employees WHERE is_active = true LOOP
    v_net_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_net_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;

    INSERT INTO public.payroll_run_items (
      payroll_run_id, employee_id,
      salary_usd, salary_ssp, deductions,
      net_pay_usd, net_pay_ssp, currency
    ) VALUES (
      v_run_id, v_emp.id,
      v_emp.salary_usd, v_emp.salary_ssp, 0,
      v_net_usd, v_net_ssp, v_emp.currency
    );

    v_total_usd := v_total_usd + v_net_usd;
    v_total_ssp := v_total_ssp + v_net_ssp;
  END LOOP;

  UPDATE public.payroll_runs
    SET total_amount_usd = v_total_usd, total_amount_ssp = v_total_ssp
   WHERE id = v_run_id;

  IF v_total_usd > 0 THEN
    UPDATE public.accounts SET balance = balance - v_total_usd WHERE id = v_payroll_acct_id;
    UPDATE public.accounts SET balance = balance + v_total_usd WHERE id = v_wages_acct_id;

    INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
      VALUES (CURRENT_DATE, 'Payroll run: ' || month_label, 'payroll', v_run_id, auth.uid())
      RETURNING id INTO v_je_id;

    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_wages_acct_id, v_total_usd, 0, 'Wages & Salaries — ' || month_label, 'USD');

    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_payroll_acct_id, 0, v_total_usd, 'Payroll account — ' || month_label, 'USD');
  END IF;

  RETURN v_run_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.run_payroll(text,uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.run_payroll(text,uuid) TO authenticated;

-- ----------------------------------------------------------------
-- 10. confirm_custody() — adds memo journal entry for internal cash movement
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_custody(
  submission_id      uuid,
  confirmed_by_id    uuid,
  actual_usd         numeric,
  actual_ssp         numeric,
  p_discrepancy_note text DEFAULT NULL
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_sub      custody_submissions%ROWTYPE;
  v_status   text;
  v_bal_next numeric;
  v_cash_usd uuid;
  v_cash_ssp uuid;
  v_je_id    uuid;
  v_role     app_role;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT * INTO v_sub FROM custody_submissions WHERE id = submission_id FOR UPDATE;

  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'Custody submission % not found', submission_id;
  END IF;

  IF v_sub.status <> 'pending' THEN
    RAISE EXCEPTION 'Submission is already %', v_sub.status;
  END IF;

  v_status := CASE
    WHEN actual_usd = v_sub.amount_usd AND actual_ssp = v_sub.amount_ssp THEN 'confirmed'
    ELSE 'discrepancy'
  END;

  UPDATE custody_submissions
     SET status           = v_status,
         confirmed_at     = now(),
         confirmed_by     = confirmed_by_id,
         discrepancy_note = p_discrepancy_note
   WHERE id = submission_id;

  IF actual_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (v_sub.to_profile_id, 'USD', actual_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + actual_usd, last_updated = now();
  END IF;

  IF actual_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (v_sub.to_profile_id, 'SSP', actual_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + actual_ssp, last_updated = now();
  END IF;

  IF actual_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, actual_usd, 0) INTO v_bal_next;
    INSERT INTO cashbook_entries (ledger_type, date, description, amount_in, amount_out, balance, source, source_id, created_by)
      VALUES ('cash_usd', CURRENT_DATE, 'Cash received from WM',
              actual_usd, 0, v_bal_next, 'custody', submission_id, auth.uid());
  END IF;

  IF actual_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, actual_ssp, 0) INTO v_bal_next;
    INSERT INTO cashbook_entries (ledger_type, date, description, amount_in, amount_out, balance, source, source_id, created_by)
      VALUES ('cash_ssp', CURRENT_DATE, 'Cash received from WM (SSP)',
              actual_ssp, 0, v_bal_next, 'custody', submission_id, auth.uid());
  END IF;

  -- Memo journal entry: internal custody movement (DR Cash / CR Cash — same account, zero net)
  SELECT id INTO v_cash_usd FROM accounts WHERE name = 'Cash (USD)' AND is_system = true LIMIT 1;
  SELECT id INTO v_cash_ssp FROM accounts WHERE name = 'Cash (SSP)' AND is_system = true LIMIT 1;

  INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
    VALUES (CURRENT_DATE, 'Custody receipt from WM', 'custody', submission_id, auth.uid())
    RETURNING id INTO v_je_id;

  IF actual_usd > 0 THEN
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_usd, actual_usd, 0, 'Cash received (USD)', 'USD');
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_usd, 0, actual_usd, 'WM cash transferred out (USD)', 'USD');
  END IF;

  IF actual_ssp > 0 THEN
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_ssp, actual_ssp, 0, 'Cash received (SSP)', 'SSP');
    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_ssp, 0, actual_ssp, 'WM cash transferred out (SSP)', 'SSP');
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.confirm_custody(uuid,uuid,numeric,numeric,text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.confirm_custody(uuid,uuid,numeric,numeric,text) TO authenticated;

-- ----------------------------------------------------------------
-- 11. perform_ssp_exchange() — adds journal entry + updates accounts.balance
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.perform_ssp_exchange(
  p_ssp_amount    numeric,
  p_exchange_rate numeric,
  p_usd_received  numeric,
  p_daily_rate    numeric  DEFAULT NULL,
  p_forex_bureau  text     DEFAULT NULL,
  p_notes         text     DEFAULT NULL,
  p_date          date     DEFAULT CURRENT_DATE
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_profile_id  uuid := auth.uid();
  v_exchange_id uuid;
  v_profit_loss numeric := NULL;
  v_bal_next    numeric;
  v_ssp_bal     numeric;
  v_cash_usd_id uuid;
  v_cash_ssp_id uuid;
  v_je_id       uuid;
  v_role        app_role;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = v_profile_id;
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF p_daily_rate IS NOT NULL AND p_daily_rate > 0 THEN
    v_profit_loss := p_usd_received - (p_ssp_amount / p_daily_rate);
  END IF;

  SELECT balance INTO v_ssp_bal
    FROM custody_balances
   WHERE profile_id = v_profile_id AND currency = 'SSP'
     FOR UPDATE;

  IF v_ssp_bal IS NULL THEN RAISE EXCEPTION 'No SSP custody balance found'; END IF;
  IF v_ssp_bal < p_ssp_amount THEN
    RAISE EXCEPTION 'Insufficient SSP balance (have %, need %)', v_ssp_bal, p_ssp_amount;
  END IF;

  UPDATE custody_balances SET balance = balance - p_ssp_amount, last_updated = now()
   WHERE profile_id = v_profile_id AND currency = 'SSP';

  INSERT INTO custody_balances (profile_id, currency, balance)
    VALUES (v_profile_id, 'USD', p_usd_received)
    ON CONFLICT (profile_id, currency)
    DO UPDATE SET balance = custody_balances.balance + p_usd_received, last_updated = now();

  SELECT get_next_ledger_balance('cash_ssp', p_date, 0, p_ssp_amount) INTO v_bal_next;
  INSERT INTO cashbook_entries (ledger_type, date, description, amount_in, amount_out, balance, source, created_by)
    VALUES ('cash_ssp', p_date,
            'SSP exchanged at bureau' || COALESCE(' — ' || p_forex_bureau, ''),
            0, p_ssp_amount, v_bal_next, 'ssp_exchange', v_profile_id);

  SELECT get_next_ledger_balance('cash_usd', p_date, p_usd_received, 0) INTO v_bal_next;
  INSERT INTO cashbook_entries (ledger_type, date, description, amount_in, amount_out, balance, source, created_by)
    VALUES ('cash_usd', p_date,
            'USD from SSP exchange' || COALESCE(' — ' || p_forex_bureau, ''),
            p_usd_received, 0, v_bal_next, 'ssp_exchange', v_profile_id);

  INSERT INTO ssp_exchanges (
    profile_id, ssp_amount, exchange_rate, usd_received,
    profit_loss_usd, forex_bureau, notes, date
  ) VALUES (
    v_profile_id, p_ssp_amount, p_exchange_rate, p_usd_received,
    v_profit_loss, p_forex_bureau, p_notes, p_date
  ) RETURNING id INTO v_exchange_id;

  INSERT INTO audit_log (table_name, record_id, action, new_data, performed_by)
    VALUES ('ssp_exchanges', v_exchange_id, 'INSERT',
            jsonb_build_object(
              'ssp_amount',      p_ssp_amount,
              'exchange_rate',   p_exchange_rate,
              'usd_received',    p_usd_received,
              'profit_loss_usd', v_profit_loss
            ),
            v_profile_id);

  SELECT id INTO v_cash_usd_id FROM accounts WHERE name = 'Cash (USD)' AND is_system = true LIMIT 1;
  SELECT id INTO v_cash_ssp_id FROM accounts WHERE name = 'Cash (SSP)' AND is_system = true LIMIT 1;

  -- Update accounts.balance: deduct SSP, add USD
  UPDATE accounts SET balance = balance - p_ssp_amount  WHERE id = v_cash_ssp_id;
  UPDATE accounts SET balance = balance + p_usd_received WHERE id = v_cash_usd_id;

  -- Journal entry: DR Cash (USD), CR Cash (SSP)
  INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
    VALUES (p_date, 'SSP exchange' || COALESCE(' — ' || p_forex_bureau, ''),
            'ssp_exchange', v_exchange_id, v_profile_id)
    RETURNING id INTO v_je_id;

  INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, v_cash_usd_id, p_usd_received, 0, 'USD received from exchange', 'USD');

  INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
    VALUES (v_je_id, v_cash_ssp_id, 0, p_ssp_amount, 'SSP given for exchange', 'SSP');

  RETURN v_exchange_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) TO authenticated;

-- ----------------------------------------------------------------
-- 12. v_trial_balance
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_trial_balance
  WITH (security_invoker = true)
AS
SELECT
  a.name,
  a.type,
  a.currency,
  SUM(jl.debit)                    AS total_debits,
  SUM(jl.credit)                   AS total_credits,
  SUM(jl.debit) - SUM(jl.credit)  AS balance
FROM public.accounts a
LEFT JOIN public.journal_lines jl ON jl.account_id = a.id
GROUP BY a.id, a.name, a.type, a.currency
ORDER BY a.type, a.name;

GRANT SELECT ON public.v_trial_balance TO authenticated;

-- ----------------------------------------------------------------
-- 13. v_profit_and_loss
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_profit_and_loss
  WITH (security_invoker = true)
AS
SELECT
  to_char(je.transaction_date, 'YYYY-MM') AS month,
  SUM(CASE WHEN a.type = 'revenue' THEN jl.credit ELSE 0 END) AS revenue,
  SUM(CASE WHEN a.type = 'expense' THEN jl.debit  ELSE 0 END) AS expenses,
  SUM(CASE WHEN a.type = 'revenue' THEN jl.credit ELSE 0 END) -
  SUM(CASE WHEN a.type = 'expense' THEN jl.debit  ELSE 0 END) AS net_profit
FROM public.journal_entries je
JOIN public.journal_lines jl ON jl.journal_entry_id = je.id
JOIN public.accounts a ON a.id = jl.account_id
GROUP BY to_char(je.transaction_date, 'YYYY-MM')
ORDER BY month DESC;

GRANT SELECT ON public.v_profit_and_loss TO authenticated;
