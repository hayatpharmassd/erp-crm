-- =============================================================
-- Migration: 008_custody_chain.sql
-- Purpose:   Cash custody chain — WM holds cash, submits to AA,
--            AA confirms receipt. Full audit + realtime.
-- =============================================================

-- Allow cashbook entries to carry a 'custody' source tag
ALTER TABLE public.cashbook_entries
  DROP CONSTRAINT IF EXISTS cashbook_entries_source_check;
ALTER TABLE public.cashbook_entries
  ADD CONSTRAINT cashbook_entries_source_check
    CHECK (source IN ('manual','expense','collection','transfer','payroll','custody'));

-- ----------------------------------------------------------------
-- 1. custody_balances — one row per (profile, currency)
-- ----------------------------------------------------------------
CREATE TABLE public.custody_balances (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id   uuid        NOT NULL REFERENCES public.profiles(id),
  currency     text        NOT NULL CHECK (currency IN ('USD','SSP')),
  balance      numeric     NOT NULL DEFAULT 0,
  last_updated timestamptz DEFAULT now(),
  UNIQUE (profile_id, currency)
);

ALTER TABLE public.custody_balances ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 2. custody_submissions — one row per cash hand-over event
-- ----------------------------------------------------------------
CREATE TABLE public.custody_submissions (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  from_profile_id  uuid        NOT NULL REFERENCES public.profiles(id),
  to_profile_id    uuid        NOT NULL REFERENCES public.profiles(id),
  amount_usd       numeric     NOT NULL DEFAULT 0,
  amount_ssp       numeric     NOT NULL DEFAULT 0,
  expected_usd     numeric     NOT NULL DEFAULT 0,
  expected_ssp     numeric     NOT NULL DEFAULT 0,
  submission_date  date        NOT NULL DEFAULT CURRENT_DATE,
  status           text        NOT NULL DEFAULT 'pending'
                               CHECK (status IN ('pending','confirmed','discrepancy')),
  discrepancy_note text,
  confirmed_at     timestamptz,
  confirmed_by     uuid        REFERENCES public.profiles(id),
  notes            text,
  created_at       timestamptz DEFAULT now()
);

ALTER TABLE public.custody_submissions ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 3. submit_custody()
--    Called by WM. Deducts from submitter's balance, inserts
--    a pending submission, writes an OUT cashbook entry.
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

REVOKE EXECUTE ON FUNCTION public.submit_custody(uuid,uuid,numeric,numeric,numeric,numeric,text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.submit_custody(uuid,uuid,numeric,numeric,numeric,numeric,text) TO authenticated;

-- ----------------------------------------------------------------
-- 4. confirm_custody()
--    Called by AA. Checks actual vs submitted, updates status,
--    credits receiver's balance, writes an IN cashbook entry.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_custody(
  submission_id    uuid,
  confirmed_by_id  uuid,
  actual_usd       numeric,
  actual_ssp       numeric,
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

REVOKE EXECUTE ON FUNCTION public.confirm_custody(uuid,uuid,numeric,numeric,text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.confirm_custody(uuid,uuid,numeric,numeric,text) TO authenticated;

-- ----------------------------------------------------------------
-- 5. receive_cash_from_erp()
--    Credits WM's custody balance when ERP cash is received.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receive_cash_from_erp(
  p_profile_id     uuid,
  p_amount_usd     numeric,
  p_amount_ssp     numeric,
  p_collection_date date,
  p_forex_rate     numeric DEFAULT 1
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

REVOKE EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid,numeric,numeric,date,numeric) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid,numeric,numeric,date,numeric) TO authenticated;

-- ----------------------------------------------------------------
-- 6. RLS policies — custody_balances
-- ----------------------------------------------------------------
CREATE POLICY "own_balance_select" ON public.custody_balances
  FOR SELECT TO authenticated
  USING (profile_id = auth.uid()
         OR public.get_app_role() IN ('accounting_assistant','accountant','auditor','admin'));

-- INSERT/UPDATE only via SECURITY DEFINER functions above
CREATE POLICY "admin_all_balances" ON public.custody_balances
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

-- ----------------------------------------------------------------
-- 7. RLS policies — custody_submissions
-- ----------------------------------------------------------------
CREATE POLICY "admin_all_submissions" ON public.custody_submissions
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "wm_own_submissions" ON public.custody_submissions
  FOR SELECT TO authenticated
  USING (from_profile_id = auth.uid()
         AND public.get_app_role() = 'wholesale_manager');

CREATE POLICY "wm_insert_submissions" ON public.custody_submissions
  FOR INSERT TO authenticated
  WITH CHECK (from_profile_id = auth.uid()
              AND public.get_app_role() = 'wholesale_manager');

CREATE POLICY "aa_select_all" ON public.custody_submissions
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accounting_assistant','accountant','auditor'));

CREATE POLICY "aa_update_status" ON public.custody_submissions
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ----------------------------------------------------------------
-- 8. Audit triggers
-- ----------------------------------------------------------------
CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.custody_balances
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.custody_submissions
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

-- ----------------------------------------------------------------
-- 9. Realtime
-- ----------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE public.custody_balances;
ALTER PUBLICATION supabase_realtime ADD TABLE public.custody_submissions;
