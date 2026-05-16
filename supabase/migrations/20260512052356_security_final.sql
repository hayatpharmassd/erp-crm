-- =============================================================
-- Migration: 013_security_final.sql
-- Purpose:   Comprehensive security hardening pass:
--              * Belt-and-suspenders REVOKE/GRANT on new RPCs
--              * Re-pin search_path on helper functions
--              * Rewrite all SECURITY DEFINER function bodies
--                to use explicit v_role variable with clear
--                "Permission denied" messages
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Helper functions — re-pin search_path (idempotent)
-- ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_app_role()
  RETURNS public.app_role
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
  SET search_path = public
AS $$
  SELECT (auth.jwt() -> 'app_metadata' ->> 'app_role')::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
  SET search_path = public
AS $$
  SELECT public.get_app_role() = 'admin'::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------
-- 2. REVOKE / GRANT belt-and-suspenders for the two new RPCs
-- ----------------------------------------------------------------

REVOKE EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) FROM anon;
GRANT  EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.perform_correction(uuid,numeric,numeric,text,text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.perform_correction(uuid,numeric,numeric,text,text) FROM anon;
GRANT  EXECUTE ON FUNCTION public.perform_correction(uuid,numeric,numeric,text,text) TO authenticated;

-- ----------------------------------------------------------------
-- 3. submit_custody — wholesale_manager or admin only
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
  v_role     app_role;
  v_sub_id   uuid;
  v_bal_usd  numeric := 0;
  v_bal_ssp  numeric := 0;
  v_bal_next numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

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

  IF amount_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, 0, amount_usd) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', CURRENT_DATE, 'Cash submission to AA',
      0, amount_usd, v_bal_next,
      'custody', v_sub_id, auth.uid()
    );
  END IF;

  IF amount_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, 0, amount_ssp) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', CURRENT_DATE, 'Cash submission to AA (SSP)',
      0, amount_ssp, v_bal_next,
      'custody', v_sub_id, auth.uid()
    );
  END IF;

  RETURN v_sub_id;
END;
$$;

-- ----------------------------------------------------------------
-- 4. confirm_custody — accounting_assistant or admin only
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
  v_role     app_role;
  v_sub      custody_submissions%ROWTYPE;
  v_status   text;
  v_bal_next numeric;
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

  IF actual_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, actual_usd, 0) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', CURRENT_DATE, 'Cash received from WM',
      actual_usd, 0, v_bal_next,
      'custody', submission_id, auth.uid()
    );
  END IF;

  IF actual_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, actual_ssp, 0) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', CURRENT_DATE, 'Cash received from WM (SSP)',
      actual_ssp, 0, v_bal_next,
      'custody', submission_id, auth.uid()
    );
  END IF;
END;
$$;

-- ----------------------------------------------------------------
-- 5. receive_cash_from_erp — wholesale_manager or admin only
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

  IF p_amount_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'SSP', p_amount_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_ssp,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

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
-- 6. run_payroll — accountant or admin only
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
  v_role            app_role;
  v_run_id          uuid;
  v_payroll_acct_id uuid;
  v_total_usd       numeric := 0;
  v_total_ssp       numeric := 0;
  v_emp             public.employees%ROWTYPE;
  v_net_usd         numeric;
  v_net_ssp         numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT id INTO v_payroll_acct_id
    FROM public.accounts
   WHERE name = 'Payroll Account' AND is_system = true
   LIMIT 1;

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

  UPDATE public.payroll_runs
     SET total_amount_usd = v_total_usd,
         total_amount_ssp = v_total_ssp
   WHERE id = v_run_id;

  IF v_total_usd > 0 THEN
    UPDATE public.accounts SET balance = balance - v_total_usd WHERE id = v_payroll_acct_id;
  END IF;

  RETURN v_run_id;
END;
$$;

-- ----------------------------------------------------------------
-- 7. transfer_funds — accounting_assistant or admin only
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

-- ----------------------------------------------------------------
-- 8. perform_ssp_exchange — accounting_assistant or admin only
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
  v_role        app_role;
  v_profile_id  uuid := auth.uid();
  v_exchange_id uuid;
  v_profit_loss numeric := NULL;
  v_bal_next    numeric;
  v_ssp_bal     numeric;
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

  IF v_ssp_bal IS NULL THEN
    RAISE EXCEPTION 'No SSP custody balance found';
  END IF;
  IF v_ssp_bal < p_ssp_amount THEN
    RAISE EXCEPTION 'Insufficient SSP balance (have %, need %)', v_ssp_bal, p_ssp_amount;
  END IF;

  UPDATE custody_balances
     SET balance = balance - p_ssp_amount, last_updated = now()
   WHERE profile_id = v_profile_id AND currency = 'SSP';

  INSERT INTO custody_balances (profile_id, currency, balance)
    VALUES (v_profile_id, 'USD', p_usd_received)
    ON CONFLICT (profile_id, currency)
    DO UPDATE SET balance = custody_balances.balance + p_usd_received,
                 last_updated = now();

  SELECT get_next_ledger_balance('cash_ssp', p_date, 0, p_ssp_amount) INTO v_bal_next;
  INSERT INTO cashbook_entries (
    ledger_type, date, description, amount_in, amount_out, balance, source, created_by
  ) VALUES (
    'cash_ssp', p_date,
    'SSP exchanged at bureau' || COALESCE(' -- ' || p_forex_bureau, ''),
    0, p_ssp_amount, v_bal_next, 'ssp_exchange', v_profile_id
  );

  SELECT get_next_ledger_balance('cash_usd', p_date, p_usd_received, 0) INTO v_bal_next;
  INSERT INTO cashbook_entries (
    ledger_type, date, description, amount_in, amount_out, balance, source, created_by
  ) VALUES (
    'cash_usd', p_date,
    'USD from SSP exchange' || COALESCE(' -- ' || p_forex_bureau, ''),
    p_usd_received, 0, v_bal_next, 'ssp_exchange', v_profile_id
  );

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

  RETURN v_exchange_id;
END;
$$;

-- ----------------------------------------------------------------
-- 9. perform_correction — accountant, auditor, or admin only
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.perform_correction(
  p_original_id           uuid,
  p_corrected_amount_in   numeric,
  p_corrected_amount_out  numeric,
  p_corrected_description text,
  p_correction_reason     text
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role     app_role;
  v_original cashbook_entries;
  v_new_id   uuid;
  v_bal_next numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'auditor', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF p_correction_reason IS NULL OR trim(p_correction_reason) = '' THEN
    RAISE EXCEPTION 'Correction reason is required';
  END IF;

  SELECT * INTO v_original FROM cashbook_entries WHERE id = p_original_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry not found';
  END IF;

  SELECT get_next_ledger_balance(
    v_original.ledger_type, v_original.date,
    p_corrected_amount_in, p_corrected_amount_out
  ) INTO v_bal_next;

  INSERT INTO cashbook_entries (
    ledger_type, date, description,
    amount_in, amount_out, balance,
    source, source_id, created_by, correction_reason
  ) VALUES (
    v_original.ledger_type,
    v_original.date,
    COALESCE(p_corrected_description, v_original.description),
    p_corrected_amount_in,
    p_corrected_amount_out,
    v_bal_next,
    'correction',
    p_original_id,
    auth.uid(),
    p_correction_reason
  ) RETURNING id INTO v_new_id;

  UPDATE cashbook_entries
     SET corrected = true, correction_reason = p_correction_reason
   WHERE id = p_original_id;

  INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, performed_by)
    VALUES ('cashbook_entries', p_original_id, 'UPDATE',
            jsonb_build_object('corrected', false),
            jsonb_build_object(
              'corrected', true,
              'correction_entry_id', v_new_id,
              'reason', p_correction_reason
            ),
            auth.uid());

  RETURN v_new_id;
END;
$$;
