-- =============================================================
-- Migration: 012_corrections.sql
-- Purpose:   CEO role, cashbook corrections, SSP exchange feature.
-- =============================================================

-- NOTE: 'ceo' was added to app_role enum via out-of-band ALTER TYPE
-- before this migration (enum ADD VALUE cannot be used in same txn).

-- ----------------------------------------------------------------
-- 1. Cashbook corrections columns
-- ----------------------------------------------------------------
ALTER TABLE public.cashbook_entries
  ADD COLUMN IF NOT EXISTS corrected         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS correction_reason text;

-- Expand source check to include correction and ssp_exchange
ALTER TABLE public.cashbook_entries
  DROP CONSTRAINT IF EXISTS cashbook_entries_source_check;

ALTER TABLE public.cashbook_entries
  ADD CONSTRAINT cashbook_entries_source_check
    CHECK (source IN (
      'manual','expense','collection','transfer','payroll',
      'custody','correction','ssp_exchange'
    ));

-- ----------------------------------------------------------------
-- 3. ssp_exchanges table
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ssp_exchanges (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id      uuid          NOT NULL REFERENCES public.profiles(id),
  ssp_amount      numeric(18,4) NOT NULL CHECK (ssp_amount > 0),
  exchange_rate   numeric(18,4) NOT NULL CHECK (exchange_rate > 0),
  usd_received    numeric(18,4) NOT NULL,
  profit_loss_usd numeric(18,4),
  forex_bureau    text,
  notes           text,
  date            date          NOT NULL DEFAULT CURRENT_DATE,
  created_at      timestamptz   NOT NULL DEFAULT now()
);

ALTER TABLE public.ssp_exchanges ENABLE ROW LEVEL SECURITY;

CREATE POLICY "aa_insert" ON public.ssp_exchanges
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = auth.uid()
    AND (SELECT app_role FROM public.profiles WHERE id = auth.uid())
         IN ('accounting_assistant', 'admin')
  );

CREATE POLICY "read_roles_select" ON public.ssp_exchanges
  FOR SELECT TO authenticated
  USING (
    (SELECT app_role FROM public.profiles WHERE id = auth.uid())
         IN ('accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin')
  );

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.ssp_exchanges
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

-- ----------------------------------------------------------------
-- 4. Add CEO to read policies on all tables
-- ----------------------------------------------------------------

-- profiles
DROP POLICY IF EXISTS "read_roles_select" ON public.profiles;
CREATE POLICY "read_roles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- forex_rates
DROP POLICY IF EXISTS "read_roles_select" ON public.forex_rates;
CREATE POLICY "read_roles_select" ON public.forex_rates
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- daily_collections
DROP POLICY IF EXISTS "write_roles_select" ON public.daily_collections;
CREATE POLICY "write_roles_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- due_collections
DROP POLICY IF EXISTS "read_roles_select" ON public.due_collections;
CREATE POLICY "read_roles_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- accounts
DROP POLICY IF EXISTS "read_roles_select" ON public.accounts;
CREATE POLICY "read_roles_select" ON public.accounts
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- transfers
DROP POLICY IF EXISTS "read_roles_select" ON public.transfers;
CREATE POLICY "read_roles_select" ON public.transfers
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- audit_log
DROP POLICY IF EXISTS "read_roles_select" ON public.audit_log;
CREATE POLICY "read_roles_select" ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','operations_manager'
  ));

-- receivables
DROP POLICY IF EXISTS "read_roles_select" ON public.receivables;
CREATE POLICY "read_roles_select" ON public.receivables
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- payables
DROP POLICY IF EXISTS "read_roles_select" ON public.payables;
CREATE POLICY "read_roles_select" ON public.payables
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant','operations_manager'
  ));

-- expenses
DROP POLICY IF EXISTS "read_roles_select" ON public.expenses;
CREATE POLICY "read_roles_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant','operations_manager'
  ));

-- employees
DROP POLICY IF EXISTS "read_roles_select" ON public.employees;
CREATE POLICY "read_roles_select" ON public.employees
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant','operations_manager'
  ));

-- payroll_runs
DROP POLICY IF EXISTS "read_roles_select" ON public.payroll_runs;
CREATE POLICY "read_roles_select" ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant'
  ));

-- payroll_run_items
DROP POLICY IF EXISTS "read_roles_select" ON public.payroll_run_items;
CREATE POLICY "read_roles_select" ON public.payroll_run_items
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant'
  ));

-- assets
DROP POLICY IF EXISTS "read_roles_select" ON public.assets;
CREATE POLICY "read_roles_select" ON public.assets
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'wholesale_manager','operations_manager'
  ));

-- cashbook_entries: add CEO
DROP POLICY IF EXISTS "read_roles_select" ON public.cashbook_entries;
CREATE POLICY "read_roles_select" ON public.cashbook_entries
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant','auditor','ceo','accounting_assistant',
    'cashier','wholesale_manager','operations_manager'
  ));

-- custody_balances: add CEO to balance visibility
DROP POLICY IF EXISTS "own_balance_select" ON public.custody_balances;
CREATE POLICY "own_balance_select" ON public.custody_balances
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid()
         OR public.get_app_role() IN (
           'accounting_assistant','accountant','auditor','ceo','admin'
         ));

-- custody_submissions: add CEO
DROP POLICY IF EXISTS "aa_select_all" ON public.custody_submissions;
CREATE POLICY "aa_select_all" ON public.custody_submissions
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo'
  ));

-- ----------------------------------------------------------------
-- 5. perform_ssp_exchange() — AA only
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
  v_profile_id    uuid := auth.uid();
  v_exchange_id   uuid;
  v_profit_loss   numeric := NULL;
  v_bal_next      numeric;
  v_ssp_bal       numeric;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = v_profile_id)
       NOT IN ('accounting_assistant','admin') THEN
    RAISE EXCEPTION 'Insufficient permissions';
  END IF;

  IF p_daily_rate IS NOT NULL AND p_daily_rate > 0 THEN
    v_profit_loss := p_usd_received - (p_ssp_amount / p_daily_rate);
  END IF;

  -- Check SSP balance exists and is sufficient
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

  -- Deduct SSP
  UPDATE custody_balances
     SET balance = balance - p_ssp_amount, last_updated = now()
   WHERE profile_id = v_profile_id AND currency = 'SSP';

  -- Add USD
  INSERT INTO custody_balances (profile_id, currency, balance)
    VALUES (v_profile_id, 'USD', p_usd_received)
    ON CONFLICT (profile_id, currency)
    DO UPDATE SET balance = custody_balances.balance + p_usd_received,
                 last_updated = now();

  -- Cashbook OUT for SSP
  SELECT get_next_ledger_balance('cash_ssp', p_date, 0, p_ssp_amount) INTO v_bal_next;
  INSERT INTO cashbook_entries (
    ledger_type, date, description, amount_in, amount_out, balance, source, created_by
  ) VALUES (
    'cash_ssp', p_date,
    'SSP exchanged at bureau' || COALESCE(' — ' || p_forex_bureau, ''),
    0, p_ssp_amount, v_bal_next, 'ssp_exchange', v_profile_id
  );

  -- Cashbook IN for USD
  SELECT get_next_ledger_balance('cash_usd', p_date, p_usd_received, 0) INTO v_bal_next;
  INSERT INTO cashbook_entries (
    ledger_type, date, description, amount_in, amount_out, balance, source, created_by
  ) VALUES (
    'cash_usd', p_date,
    'USD from SSP exchange' || COALESCE(' — ' || p_forex_bureau, ''),
    p_usd_received, 0, v_bal_next, 'ssp_exchange', v_profile_id
  );

  -- Record exchange
  INSERT INTO ssp_exchanges (
    profile_id, ssp_amount, exchange_rate, usd_received,
    profit_loss_usd, forex_bureau, notes, date
  ) VALUES (
    v_profile_id, p_ssp_amount, p_exchange_rate, p_usd_received,
    v_profit_loss, p_forex_bureau, p_notes, p_date
  ) RETURNING id INTO v_exchange_id;

  -- Audit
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

REVOKE EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric,numeric,numeric,numeric,text,text,date) TO authenticated;

-- ----------------------------------------------------------------
-- 6. perform_correction() — accountant/auditor/admin
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.perform_correction(
  p_original_id              uuid,
  p_corrected_amount_in      numeric,
  p_corrected_amount_out     numeric,
  p_corrected_description    text,
  p_correction_reason        text
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_original    cashbook_entries;
  v_new_id      uuid;
  v_bal_next    numeric;
BEGIN
  IF (SELECT app_role FROM profiles WHERE id = auth.uid())
       NOT IN ('accountant','auditor','admin') THEN
    RAISE EXCEPTION 'Insufficient permissions';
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

REVOKE EXECUTE ON FUNCTION public.perform_correction(uuid,numeric,numeric,text,text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.perform_correction(uuid,numeric,numeric,text,text) TO authenticated;
