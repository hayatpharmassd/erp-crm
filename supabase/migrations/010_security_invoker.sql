-- =============================================================
-- Migration: 010_security_invoker.sql
-- Purpose:   Add internal role checks to all SECURITY DEFINER
--            functions so authenticated-but-wrong-role callers
--            are rejected at the function level, not just by RLS.
--            Convert get_next_ledger_balance to SECURITY INVOKER
--            since it only reads data and needs no privilege
--            elevation.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. get_next_ledger_balance — demote to SECURITY INVOKER
--    No privilege elevation needed; callers already have SELECT
--    on cashbook_entries via RLS. When called from within another
--    SECURITY DEFINER function the effective role is still the
--    owner (postgres), so balance reads continue to work.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_next_ledger_balance(
  p_ledger_type text,
  p_date        date,
  p_amount_in   numeric,
  p_amount_out  numeric
) RETURNS numeric
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
DECLARE
  v_last_balance numeric := 0;
BEGIN
  SELECT balance INTO v_last_balance
  FROM cashbook_entries
  WHERE ledger_type = p_ledger_type
    AND date <= p_date
  ORDER BY date DESC, created_at DESC
  LIMIT 1;

  RETURN COALESCE(v_last_balance, 0) + p_amount_in - p_amount_out;
END;
$$;

-- ----------------------------------------------------------------
-- 2. submit_custody — wholesale_manager or admin only
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_custody(
  from_id      uuid,
  to_id        uuid,
  amount_usd   numeric,
  amount_ssp   numeric,
  expected_usd numeric,
  expected_ssp numeric,
  p_notes      text DEFAULT NULL
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_sub_id    uuid;
  v_bal_usd   numeric := 0;
  v_bal_ssp   numeric := 0;
  v_bal_next  numeric;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = auth.uid())
       NOT IN ('admin', 'wholesale_manager') THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;

  -- Read current balances (with row lock so concurrent calls serialise)
  SELECT COALESCE(SUM(balance) FILTER (WHERE currency = 'USD'), 0),
         COALESCE(SUM(balance) FILTER (WHERE currency = 'SSP'), 0)
    INTO v_bal_usd, v_bal_ssp
    FROM custody_balances
   WHERE profile_id = from_id
     FOR UPDATE;

  IF amount_usd > v_bal_usd THEN
    RAISE EXCEPTION 'Insufficient USD custody balance (have %, submitting %)', v_bal_usd, amount_usd;
  END IF;
  IF amount_ssp > v_bal_ssp THEN
    RAISE EXCEPTION 'Insufficient SSP custody balance (have %, submitting %)', v_bal_ssp, amount_ssp;
  END IF;

  -- Deduct from submitter
  IF amount_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (from_id, 'USD', -amount_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance - amount_usd,
                   last_updated = now();
  END IF;

  IF amount_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (from_id, 'SSP', -amount_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance - amount_ssp,
                   last_updated = now();
  END IF;

  -- Insert submission record
  INSERT INTO custody_submissions (
    from_profile_id, to_profile_id,
    amount_usd, amount_ssp,
    expected_usd, expected_ssp,
    notes
  ) VALUES (
    from_id, to_id,
    amount_usd, amount_ssp,
    expected_usd, expected_ssp,
    p_notes
  )
  RETURNING id INTO v_sub_id;

  -- Cashbook OUT for USD
  IF amount_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, 0, amount_usd)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', CURRENT_DATE,
      'Cash submission to AA',
      0, amount_usd, v_bal_next,
      'custody', v_sub_id, auth.uid()
    );
  END IF;

  -- Cashbook OUT for SSP
  IF amount_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, 0, amount_ssp)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', CURRENT_DATE,
      'Cash submission to AA (SSP)',
      0, amount_ssp, v_bal_next,
      'custody', v_sub_id, auth.uid()
    );
  END IF;

  RETURN v_sub_id;
END;
$$;

-- ----------------------------------------------------------------
-- 3. confirm_custody — accounting_assistant or admin only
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
  v_sub       custody_submissions%ROWTYPE;
  v_status    text;
  v_bal_next  numeric;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = auth.uid())
       NOT IN ('admin', 'accounting_assistant') THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;

  SELECT * INTO v_sub
    FROM custody_submissions
   WHERE id = submission_id
     FOR UPDATE;

  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'Custody submission % not found', submission_id;
  END IF;

  IF v_sub.status <> 'pending' THEN
    RAISE EXCEPTION 'Submission is already %', v_sub.status;
  END IF;

  -- Determine status
  v_status := CASE
    WHEN actual_usd = v_sub.amount_usd AND actual_ssp = v_sub.amount_ssp THEN 'confirmed'
    ELSE 'discrepancy'
  END;

  -- Update submission
  UPDATE custody_submissions
     SET status           = v_status,
         confirmed_at     = now(),
         confirmed_by     = confirmed_by_id,
         discrepancy_note = p_discrepancy_note
   WHERE id = submission_id;

  -- Credit receiver's custody balance with what was actually received
  IF actual_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (v_sub.to_profile_id, 'USD', actual_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + actual_usd,
                   last_updated = now();
  END IF;

  IF actual_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (v_sub.to_profile_id, 'SSP', actual_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + actual_ssp,
                   last_updated = now();
  END IF;

  -- Cashbook IN for USD (AA side)
  IF actual_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, actual_usd, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', CURRENT_DATE,
      'Cash received from WM',
      actual_usd, 0, v_bal_next,
      'custody', submission_id, auth.uid()
    );
  END IF;

  -- Cashbook IN for SSP (AA side)
  IF actual_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, actual_ssp, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', CURRENT_DATE,
      'Cash received from WM (SSP)',
      actual_ssp, 0, v_bal_next,
      'custody', submission_id, auth.uid()
    );
  END IF;
END;
$$;

-- ----------------------------------------------------------------
-- 4. receive_cash_from_erp — wholesale_manager or admin only
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_cash_from_erp(
  p_profile_id      uuid,
  p_amount_usd      numeric,
  p_amount_ssp      numeric,
  p_collection_date date,
  p_forex_rate      numeric DEFAULT 1
)
  RETURNS numeric
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_new_balance  numeric := 0;
  v_bal_next     numeric;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = auth.uid())
       NOT IN ('admin', 'wholesale_manager') THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;

  -- Credit USD
  IF p_amount_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'USD', p_amount_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_usd,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

    SELECT get_next_ledger_balance('cash_usd', p_collection_date, p_amount_usd, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, created_by
    ) VALUES (
      'cash_usd', p_collection_date,
      'Cash received from ERP/sales',
      p_amount_usd, 0, v_bal_next,
      'custody', auth.uid()
    );
  END IF;

  -- Credit SSP
  IF p_amount_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'SSP', p_amount_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_ssp,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

    SELECT get_next_ledger_balance('cash_ssp', p_collection_date, p_amount_ssp, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      forex_rate_used,
      source, created_by
    ) VALUES (
      'cash_ssp', p_collection_date,
      'Cash received from ERP/sales (SSP)',
      p_amount_ssp, 0, v_bal_next,
      p_forex_rate,
      'custody', auth.uid()
    );
  END IF;

  -- Return combined USD-equiv balance (approximate)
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

-- ----------------------------------------------------------------
-- 5. run_payroll — accountant or admin only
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
  v_run_id            uuid;
  v_payroll_acct_id   uuid;
  v_total_usd         numeric := 0;
  v_total_ssp         numeric := 0;
  v_emp               public.employees%ROWTYPE;
  v_net_usd           numeric;
  v_net_ssp           numeric;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = auth.uid())
       NOT IN ('admin', 'accountant') THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;

  -- Locate the system payroll account
  SELECT id INTO v_payroll_acct_id
  FROM public.accounts
  WHERE name = 'Payroll Account' AND is_system = true
  LIMIT 1;

  IF v_payroll_acct_id IS NULL THEN
    RAISE EXCEPTION 'System account "Payroll Account" not found';
  END IF;

  -- Create the payroll run header (draft status)
  INSERT INTO public.payroll_runs (month_label, status, run_by, total_amount_usd, total_amount_ssp)
  VALUES (month_label, 'draft', run_by_id, 0, 0)
  RETURNING id INTO v_run_id;

  -- Process each active employee
  FOR v_emp IN
    SELECT * FROM public.employees WHERE is_active = true
  LOOP
    v_net_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_net_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;

    INSERT INTO public.payroll_run_items (
      payroll_run_id, employee_id,
      salary_usd, salary_ssp,
      deductions,
      net_pay_usd, net_pay_ssp,
      currency
    ) VALUES (
      v_run_id, v_emp.id,
      v_emp.salary_usd, v_emp.salary_ssp,
      0,
      v_net_usd, v_net_ssp,
      v_emp.currency
    );

    v_total_usd := v_total_usd + v_net_usd;
    v_total_ssp := v_total_ssp + v_net_ssp;
  END LOOP;

  -- Update run totals
  UPDATE public.payroll_runs
  SET total_amount_usd = v_total_usd,
      total_amount_ssp = v_total_ssp
  WHERE id = v_run_id;

  -- Debit the payroll account (USD portion only — SSP handled separately)
  IF v_total_usd > 0 THEN
    UPDATE public.accounts
    SET balance = balance - v_total_usd
    WHERE id = v_payroll_acct_id;
  END IF;

  RETURN v_run_id;
END;
$$;

-- ----------------------------------------------------------------
-- 6. transfer_funds — accounting_assistant or admin only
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
  v_from     public.accounts%ROWTYPE;
  v_to       public.accounts%ROWTYPE;
  v_to_amt   numeric;
  v_xfer_id  uuid;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = auth.uid())
       NOT IN ('admin', 'accounting_assistant') THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;

  IF amount <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be positive';
  END IF;

  IF from_id = to_id THEN
    RAISE EXCEPTION 'Source and destination accounts must differ';
  END IF;

  -- Lock rows in consistent order (smaller UUID first) to avoid deadlocks
  IF from_id < to_id THEN
    SELECT * INTO v_from FROM public.accounts WHERE id = from_id FOR UPDATE;
    SELECT * INTO v_to   FROM public.accounts WHERE id = to_id   FOR UPDATE;
  ELSE
    SELECT * INTO v_to   FROM public.accounts WHERE id = to_id   FOR UPDATE;
    SELECT * INTO v_from FROM public.accounts WHERE id = from_id FOR UPDATE;
  END IF;

  IF v_from.id IS NULL THEN RAISE EXCEPTION 'Source account % not found', from_id; END IF;
  IF v_to.id   IS NULL THEN RAISE EXCEPTION 'Destination account % not found', to_id; END IF;

  -- Calculate destination amount, converting currencies if needed
  v_to_amt := CASE
    WHEN v_from.currency = 'USD' AND v_to.currency = 'SSP' THEN amount * rate
    WHEN v_from.currency = 'SSP' AND v_to.currency = 'USD' THEN amount / NULLIF(rate, 0)
    ELSE amount
  END;

  -- Update balances
  UPDATE public.accounts SET balance = balance - amount   WHERE id = from_id;
  UPDATE public.accounts SET balance = balance + v_to_amt WHERE id = to_id;

  -- Record the transfer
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
