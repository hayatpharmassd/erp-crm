-- =============================================================
-- Migration: 004_functions_and_triggers.sql
-- Purpose:   Audit trigger, transfer_funds(), run_payroll()
-- =============================================================

-- ----------------------------------------------------------------
-- 1. audit_trigger()
--    SECURITY DEFINER so it can INSERT into audit_log regardless
--    of the calling user's RLS policies on that table.
--    Lives in private schema — not reachable via the Data API.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.audit_trigger()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_log (
    table_name,
    record_id,
    action,
    old_data,
    new_data,
    performed_by
  ) VALUES (
    TG_TABLE_NAME,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END,
    TG_OP::public.audit_action,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END,
    auth.uid()
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

-- ----------------------------------------------------------------
-- 2. Attach audit trigger to all tables except audit_log and
--    system_settings (singleton config, not auditable by design).
-- ----------------------------------------------------------------

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.forex_rates
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.daily_collections
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.due_collections
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.transfers
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.receivables
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.payables
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.payroll_runs
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.payroll_run_items
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

-- ----------------------------------------------------------------
-- 3. transfer_funds()
--    Updates both account balances atomically. Handles cross-
--    currency transfers via the rate parameter (SSP per USD).
--    Inserts a transfers record as part of the same transaction.
--
--    Row locking order is always lower-id first to prevent
--    deadlocks when two concurrent transfers touch the same pair.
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

-- ----------------------------------------------------------------
-- 4. run_payroll()
--    Reads all active employees, creates payroll_run +
--    payroll_run_items rows, debits the Payroll Account — all
--    in one transaction. Returns the new payroll_run id.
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
