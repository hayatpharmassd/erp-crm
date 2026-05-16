-- ── 024: Fix view, RLS policies, and post_manual_journal RPC ─────────────────

-- 1. Fix v_invoice_aging — exclude soft-deleted invoices
CREATE OR REPLACE VIEW v_invoice_aging AS
SELECT
  i.id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.total_amount,
  i.total_paid,
  COALESCE(i.total_amount - i.total_paid, 0) AS balance_due,
  i.currency,
  i.payment_status,
  i.location,
  i.sell_note,
  i.staff_note,
  i.source,
  i.erp_invoice_id,
  i.created_by,
  i.created_at,
  i.updated_at,
  c.name          AS customer_name,
  c.id            AS customer_id,
  c.customer_type,
  c.contact_number,
  (CURRENT_DATE - i.invoice_date) AS days_outstanding,
  CASE
    WHEN i.payment_status IN ('paid','written_off')       THEN i.payment_status
    WHEN (CURRENT_DATE - i.invoice_date) <= 0             THEN 'current'
    WHEN (CURRENT_DATE - i.invoice_date) <= 30            THEN '1-30 days'
    WHEN (CURRENT_DATE - i.invoice_date) <= 60            THEN '31-60 days'
    WHEN (CURRENT_DATE - i.invoice_date) <= 90            THEN '61-90 days'
    ELSE '90+ days'
  END AS aging_bucket
FROM invoices i
JOIN customers c ON c.id = i.customer_id
WHERE c.is_active = true
  AND i.deleted_at IS NULL;

-- 2. Fix journal RLS policies — use get_app_role() (consistent with all other tables)
DROP POLICY IF EXISTS "je_select" ON journal_entries;
CREATE POLICY "je_select" ON journal_entries FOR SELECT
  USING (get_app_role() IN ('accountant','auditor','admin','ceo'));

DROP POLICY IF EXISTS "je_insert" ON journal_entries;
CREATE POLICY "je_insert" ON journal_entries FOR INSERT
  WITH CHECK (get_app_role() IN ('accountant','admin'));

DROP POLICY IF EXISTS "je_update" ON journal_entries;
CREATE POLICY "je_update" ON journal_entries FOR UPDATE
  USING (get_app_role() IN ('accountant','admin'));

DROP POLICY IF EXISTS "jl_select" ON journal_lines;
CREATE POLICY "jl_select" ON journal_lines FOR SELECT
  USING (get_app_role() IN ('accountant','auditor','admin','ceo'));

DROP POLICY IF EXISTS "jl_insert" ON journal_lines;
CREATE POLICY "jl_insert" ON journal_lines FOR INSERT
  WITH CHECK (get_app_role() IN ('accountant','admin'));

-- 3. Fix post_manual_journal — use get_app_role(), fix description/memo duplication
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
  _desc     text;
BEGIN
  _role := get_app_role()::text;
  IF _role NOT IN ('accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  FOR _line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    _total_dr := _total_dr + COALESCE((_line->>'debit')::numeric,  0);
    _total_cr := _total_cr + COALESCE((_line->>'credit')::numeric, 0);
  END LOOP;

  IF ABS(_total_dr - _total_cr) > 0.01 THEN
    RAISE EXCEPTION 'Journal does not balance: debits=% credits=%', _total_dr, _total_cr;
  END IF;

  -- description is the required legacy field; memo is the human note
  _desc := initcap(replace(p_source_type, '_', ' ')) ||
           CASE WHEN p_memo IS NOT NULL AND p_memo <> '' THEN ': ' || p_memo ELSE '' END;

  INSERT INTO journal_entries (transaction_date, source_type, description, memo, period_month, created_by)
  VALUES (p_date, p_source_type, _desc, p_memo, p_period_month, auth.uid())
  RETURNING id INTO _entry_id;

  FOR _line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO journal_lines (journal_entry_id, account_id, description, debit, credit, currency)
    VALUES (
      _entry_id,
      (_line->>'account_id')::uuid,
      _line->>'description',
      COALESCE((_line->>'debit')::numeric,  0),
      COALESCE((_line->>'credit')::numeric, 0),
      COALESCE(_line->>'currency', 'USD')
    );
  END LOOP;

  RETURN _entry_id;
END;
$$;

GRANT EXECUTE ON FUNCTION post_manual_journal(date,text,text,text,jsonb) TO authenticated;
