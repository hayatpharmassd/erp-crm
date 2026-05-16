-- ── 022: Universal Audit + Manual Journal ────────────────────────────────────

-- 1. Add ip_address to audit_log
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS ip_address text;

-- 2. Universal audit trigger function
CREATE OR REPLACE FUNCTION fn_audit_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _record_id text;
  _old_data  jsonb;
  _new_data  jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    _record_id := OLD.id::text;
    _old_data  := to_jsonb(OLD);
    _new_data  := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    _record_id := NEW.id::text;
    _old_data  := to_jsonb(OLD);
    _new_data  := to_jsonb(NEW);
  ELSE
    _record_id := NEW.id::text;
    _old_data  := NULL;
    _new_data  := to_jsonb(NEW);
  END IF;

  INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, performed_by)
  VALUES (
    TG_TABLE_NAME,
    _record_id,
    TG_OP::audit_action,
    _old_data,
    _new_data,
    auth.uid()
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

-- 3. Attach trigger to 23 tables
DO $$
DECLARE
  _tables text[] := ARRAY[
    'daily_collections','due_collections','cashbook_entries',
    'invoice_payments','invoice_payment_lines','invoices','customers',
    'expenses','receivables','payables','employees','payroll_runs',
    'payroll_run_items','assets','transfers','forex_rates',
    'custody_submissions','custody_balances','ssp_exchanges',
    'petty_cash_floats','notifications','profiles','accounts'
  ];
  _t text;
BEGIN
  FOREACH _t IN ARRAY _tables LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_audit_%I ON %I;
       CREATE TRIGGER trg_audit_%I
       AFTER INSERT OR UPDATE OR DELETE ON %I
       FOR EACH ROW EXECUTE FUNCTION fn_audit_trigger()',
      _t, _t, _t, _t
    );
  END LOOP;
END;
$$;

-- 4. journal_entries: add memo, period_month, fix source_type constraint
ALTER TABLE journal_entries
  ADD COLUMN IF NOT EXISTS memo         text,
  ADD COLUMN IF NOT EXISTS period_month text;

ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_source_type_check;
ALTER TABLE journal_entries
  ALTER COLUMN source_type SET DEFAULT 'system';
ALTER TABLE journal_entries
  ADD CONSTRAINT journal_entries_source_type_check
  CHECK (source_type IN ('system','collection','manual_journal','opening_balance','adjustment'));

-- 5. Enable RLS on journal tables (safe if already enabled)
DO $$ BEGIN
  ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN OTHERS THEN NULL;
END; $$;

DO $$ BEGIN
  ALTER TABLE journal_lines ENABLE ROW LEVEL SECURITY;
EXCEPTION WHEN OTHERS THEN NULL;
END; $$;

DROP POLICY IF EXISTS "je_select" ON journal_entries;
CREATE POLICY "je_select" ON journal_entries FOR SELECT
  USING ((auth.jwt() ->> 'app_role') IN ('accountant','auditor','admin','ceo'));

DROP POLICY IF EXISTS "je_insert" ON journal_entries;
CREATE POLICY "je_insert" ON journal_entries FOR INSERT
  WITH CHECK ((auth.jwt() ->> 'app_role') IN ('accountant','admin'));

DROP POLICY IF EXISTS "je_update" ON journal_entries;
CREATE POLICY "je_update" ON journal_entries FOR UPDATE
  USING ((auth.jwt() ->> 'app_role') IN ('accountant','admin'));

DROP POLICY IF EXISTS "jl_select" ON journal_lines;
CREATE POLICY "jl_select" ON journal_lines FOR SELECT
  USING ((auth.jwt() ->> 'app_role') IN ('accountant','auditor','admin','ceo'));

DROP POLICY IF EXISTS "jl_insert" ON journal_lines;
CREATE POLICY "jl_insert" ON journal_lines FOR INSERT
  WITH CHECK ((auth.jwt() ->> 'app_role') IN ('accountant','admin'));

-- 6. post_manual_journal RPC
CREATE OR REPLACE FUNCTION post_manual_journal(
  p_date         date,
  p_period_month text,
  p_source_type  text,
  p_memo         text,
  p_lines        jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role     text;
  _entry_id uuid;
  _line     jsonb;
  _total_dr numeric := 0;
  _total_cr numeric := 0;
BEGIN
  _role := auth.jwt() ->> 'app_role';
  IF _role NOT IN ('accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  FOR _line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    _total_dr := _total_dr + COALESCE((_line->>'debit')::numeric, 0);
    _total_cr := _total_cr + COALESCE((_line->>'credit')::numeric, 0);
  END LOOP;

  IF ABS(_total_dr - _total_cr) > 0.01 THEN
    RAISE EXCEPTION 'Journal does not balance: debits=% credits=%', _total_dr, _total_cr;
  END IF;

  INSERT INTO journal_entries (transaction_date, source_type, description, memo, period_month, created_by)
  VALUES (p_date, p_source_type, p_memo, p_memo, p_period_month, auth.uid())
  RETURNING id INTO _entry_id;

  FOR _line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO journal_lines (journal_entry_id, account_id, description, debit, credit, currency)
    VALUES (
      _entry_id,
      (_line->>'account_id')::uuid,
      _line->>'description',
      COALESCE((_line->>'debit')::numeric, 0),
      COALESCE((_line->>'credit')::numeric, 0),
      COALESCE(_line->>'currency','USD')
    );
  END LOOP;

  RETURN _entry_id;
END;
$$;

GRANT EXECUTE ON FUNCTION post_manual_journal(date,text,text,text,jsonb) TO authenticated;
