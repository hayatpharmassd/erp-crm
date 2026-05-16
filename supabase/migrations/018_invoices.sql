-- =============================================================
-- Migration: 018_invoices.sql
-- Purpose:   Invoice tracking system — customers, invoices,
--            payments, aging views, ERP import, cashbook wiring.
-- =============================================================

-- ----------------------------------------------------------------
-- 0. Extend cashbook source constraint to include 'invoice'
-- ----------------------------------------------------------------
ALTER TABLE public.cashbook_entries
  DROP CONSTRAINT IF EXISTS cashbook_entries_source_check;
ALTER TABLE public.cashbook_entries
  ADD CONSTRAINT cashbook_entries_source_check
    CHECK (source IN ('manual','expense','collection','transfer',
                      'payroll','custody','invoice'));

-- ----------------------------------------------------------------
-- 1. customers
-- ----------------------------------------------------------------
CREATE TABLE public.customers (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text        NOT NULL,
  contact_number text,
  location       text,
  customer_type  text        NOT NULL DEFAULT 'retail'
                             CHECK (customer_type IN
                               ('retail','wholesale','employee','clinic','other')),
  erp_reference  text,
  notes          text,
  is_active      boolean     NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 2. invoices
-- ----------------------------------------------------------------
CREATE TABLE public.invoices (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id    uuid        NOT NULL REFERENCES public.customers(id),
  invoice_number text        NOT NULL,
  invoice_date   date        NOT NULL,
  due_date       date,
  total_amount   numeric     NOT NULL,
  total_paid     numeric     NOT NULL DEFAULT 0,
  balance_due    numeric     GENERATED ALWAYS AS (total_amount - total_paid) STORED,
  currency       text        NOT NULL DEFAULT 'USD'
                             CHECK (currency IN ('USD','SSP')),
  payment_status text        NOT NULL DEFAULT 'due'
                             CHECK (payment_status IN
                               ('due','partial','paid','written_off')),
  location       text,
  added_by       text,
  sell_note      text,
  staff_note     text,
  source         text        NOT NULL DEFAULT 'manual'
                             CHECK (source IN ('manual','erp_import','csv_import')),
  erp_invoice_id text,
  created_by     uuid        REFERENCES public.profiles(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_invoices_number ON public.invoices(invoice_number);

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 3. invoice_payments  (header row per collection event)
-- ----------------------------------------------------------------
CREATE TABLE public.invoice_payments (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_date     date        NOT NULL,
  collected_by     uuid        REFERENCES public.profiles(id),
  collector_name   text,
  total_amount_usd numeric     NOT NULL DEFAULT 0,
  total_amount_ssp numeric     NOT NULL DEFAULT 0,
  notes            text,
  wm_month_sheet   text,
  status           text        NOT NULL DEFAULT 'pending'
                               CHECK (status IN ('pending','confirmed','discrepancy')),
  payroll_run_id   uuid        REFERENCES public.payroll_runs(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoice_payments ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 4. invoice_payment_lines  (one row per invoice inside a payment)
-- ----------------------------------------------------------------
CREATE TABLE public.invoice_payment_lines (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id     uuid        NOT NULL REFERENCES public.invoice_payments(id) ON DELETE CASCADE,
  invoice_id     uuid        NOT NULL REFERENCES public.invoices(id),
  amount_applied numeric     NOT NULL,
  currency       text        NOT NULL DEFAULT 'USD',
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.invoice_payment_lines ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 5. RLS — customers
-- ----------------------------------------------------------------
CREATE POLICY "admin_all" ON public.customers
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.customers
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo'
  ));

CREATE POLICY "aa_insert" ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "aa_update" ON public.customers
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ----------------------------------------------------------------
-- 6. RLS — invoices
-- ----------------------------------------------------------------
CREATE POLICY "admin_all" ON public.invoices
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.invoices
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo'
  ));

CREATE POLICY "aa_insert" ON public.invoices
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "aa_update" ON public.invoices
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ----------------------------------------------------------------
-- 7. RLS — invoice_payments
-- ----------------------------------------------------------------
CREATE POLICY "admin_all" ON public.invoice_payments
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.invoice_payments
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo'
  ));

-- ----------------------------------------------------------------
-- 8. RLS — invoice_payment_lines
-- ----------------------------------------------------------------
CREATE POLICY "admin_all" ON public.invoice_payment_lines
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.invoice_payment_lines
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo'
  ));

-- ----------------------------------------------------------------
-- 9. apply_invoice_payment()
--    Atomically: creates payment + lines, updates invoice balances,
--    writes cashbook IN/OUT entries.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_invoice_payment(
  p_payment_date     date,
  p_collected_by     uuid,
  p_collector_name   text,
  p_total_amount_usd numeric,
  p_total_amount_ssp numeric,
  p_notes            text,
  p_wm_month_sheet   text,
  p_lines            jsonb
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role           app_role;
  v_payment_id     uuid;
  v_line           jsonb;
  v_invoice_id     uuid;
  v_amount         numeric;
  v_currency       text;
  v_new_total_paid numeric;
  v_total_amount   numeric;
  v_bal_next       numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager','accounting_assistant','accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot record invoice payments', v_role;
  END IF;

  IF (p_total_amount_usd + p_total_amount_ssp) <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  -- Insert payment header (confirmed immediately since this function is the authority)
  INSERT INTO invoice_payments (
    payment_date, collected_by, collector_name,
    total_amount_usd, total_amount_ssp,
    notes, wm_month_sheet, status
  ) VALUES (
    p_payment_date,
    p_collected_by,
    p_collector_name,
    p_total_amount_usd,
    p_total_amount_ssp,
    p_notes,
    p_wm_month_sheet,
    'confirmed'
  ) RETURNING id INTO v_payment_id;

  -- Process each payment line
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_invoice_id := (v_line->>'invoice_id')::uuid;
    v_amount     := (v_line->>'amount_applied')::numeric;
    v_currency   := COALESCE(v_line->>'currency', 'USD');

    IF v_amount <= 0 THEN CONTINUE; END IF;

    INSERT INTO invoice_payment_lines (
      payment_id, invoice_id, amount_applied, currency
    ) VALUES (v_payment_id, v_invoice_id, v_amount, v_currency);

    -- Apply to invoice
    UPDATE invoices
       SET total_paid = total_paid + v_amount,
           updated_at = now()
     WHERE id = v_invoice_id
    RETURNING total_paid, total_amount
      INTO v_new_total_paid, v_total_amount;

    UPDATE invoices
       SET payment_status = CASE
             WHEN v_new_total_paid >= v_total_amount THEN 'paid'
             WHEN v_new_total_paid > 0               THEN 'partial'
             ELSE 'due'
           END
     WHERE id = v_invoice_id;
  END LOOP;

  -- Cashbook: cash_usd IN + due_usd OUT
  IF p_total_amount_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', p_payment_date, p_total_amount_usd, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due invoice payment',
      p_total_amount_usd, 0, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );

    SELECT get_next_ledger_balance('due_usd', p_payment_date, 0, p_total_amount_usd)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'due_usd', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due payment settled',
      0, p_total_amount_usd, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );
  END IF;

  -- Cashbook: cash_ssp IN + due_ssp OUT
  IF p_total_amount_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', p_payment_date, p_total_amount_ssp, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due invoice payment (SSP)',
      p_total_amount_ssp, 0, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );

    SELECT get_next_ledger_balance('due_ssp', p_payment_date, 0, p_total_amount_ssp)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'due_ssp', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due payment settled (SSP)',
      0, p_total_amount_ssp, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );
  END IF;

  RETURN v_payment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_invoice_payment(date,uuid,text,numeric,numeric,text,text,jsonb) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.apply_invoice_payment(date,uuid,text,numeric,numeric,text,text,jsonb) TO authenticated;

-- ----------------------------------------------------------------
-- 10. import_erp_invoices()
--     Accepts JSONB array of ERP rows; upserts customers by
--     name+contact; skips duplicate invoice_numbers.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.import_erp_invoices(data jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role           app_role;
  v_item           jsonb;
  v_customer_id    uuid;
  v_invoice_number text;
  v_payment_status text;
  v_imported       int := 0;
  v_skipped        int := 0;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant','accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied: only accounting roles can import invoices';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(data) LOOP
    v_invoice_number := TRIM(COALESCE(v_item->>'invoice_number',''));

    IF v_invoice_number = '' THEN CONTINUE; END IF;

    IF EXISTS (SELECT 1 FROM invoices WHERE invoice_number = v_invoice_number) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    -- Find or create customer
    SELECT id INTO v_customer_id
      FROM customers
     WHERE name = TRIM(COALESCE(v_item->>'customer_name',''))
       AND COALESCE(contact_number,'') =
           COALESCE(NULLIF(TRIM(COALESCE(v_item->>'contact_number','')), ''), '')
     LIMIT 1;

    IF v_customer_id IS NULL THEN
      INSERT INTO customers (name, contact_number, location, customer_type)
      VALUES (
        TRIM(COALESCE(v_item->>'customer_name','Unknown')),
        NULLIF(TRIM(COALESCE(v_item->>'contact_number','')), ''),
        NULLIF(TRIM(COALESCE(v_item->>'location','')),       ''),
        'retail'
      )
      RETURNING id INTO v_customer_id;
    END IF;

    v_payment_status := CASE LOWER(COALESCE(TRIM(v_item->>'payment_status'),'due'))
      WHEN 'due'     THEN 'due'
      WHEN 'partial' THEN 'partial'
      WHEN 'paid'    THEN 'paid'
      ELSE 'due'
    END;

    INSERT INTO invoices (
      customer_id, invoice_number, invoice_date,
      total_amount, total_paid, payment_status,
      location, source, erp_invoice_id, created_by
    ) VALUES (
      v_customer_id,
      v_invoice_number,
      (v_item->>'invoice_date')::date,
      COALESCE((v_item->>'total_amount')::numeric, 0),
      COALESCE((v_item->>'total_paid')::numeric,   0),
      v_payment_status,
      NULLIF(TRIM(COALESCE(v_item->>'location','')), ''),
      'erp_import',
      v_invoice_number,
      auth.uid()
    );

    v_imported := v_imported + 1;
  END LOOP;

  RETURN jsonb_build_object('imported', v_imported, 'skipped', v_skipped);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.import_erp_invoices(jsonb) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.import_erp_invoices(jsonb) TO authenticated;

-- ----------------------------------------------------------------
-- 11. v_customer_outstanding
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_customer_outstanding
WITH (security_invoker = true)
AS
SELECT
  c.id,
  c.name,
  c.customer_type,
  c.contact_number,
  c.location,
  c.is_active,
  COUNT(i.id)
    FILTER (WHERE i.payment_status NOT IN ('paid','written_off'))       AS open_invoices,
  COALESCE(
    SUM(i.balance_due)
      FILTER (WHERE i.payment_status NOT IN ('paid','written_off')), 0) AS total_outstanding,
  MIN(i.invoice_date)
    FILTER (WHERE i.payment_status NOT IN ('paid','written_off'))       AS oldest_due_date,
  MAX(i.invoice_date)
    FILTER (WHERE i.payment_status NOT IN ('paid','written_off'))       AS latest_due_date
FROM   public.customers c
LEFT JOIN public.invoices i ON i.customer_id = c.id
WHERE  c.is_active = true
GROUP  BY c.id, c.name, c.customer_type, c.contact_number, c.location, c.is_active;

-- ----------------------------------------------------------------
-- 12. v_invoice_aging  (excludes paid/written_off)
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_invoice_aging
WITH (security_invoker = true)
AS
SELECT
  i.id,
  i.customer_id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.total_amount,
  i.total_paid,
  i.balance_due,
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
  c.name           AS customer_name,
  c.customer_type,
  c.contact_number,
  (CURRENT_DATE - i.invoice_date)::integer AS days_outstanding,
  CASE
    WHEN (CURRENT_DATE - i.invoice_date) <= 30 THEN '0-30 days'
    WHEN (CURRENT_DATE - i.invoice_date) <= 60 THEN '31-60 days'
    WHEN (CURRENT_DATE - i.invoice_date) <= 90 THEN '61-90 days'
    ELSE '90+ days'
  END AS aging_bucket
FROM   public.invoices i
JOIN   public.customers c ON c.id = i.customer_id
WHERE  i.payment_status NOT IN ('paid','written_off');

-- ----------------------------------------------------------------
-- 13. Audit triggers
-- ----------------------------------------------------------------
CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payment_lines
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

-- ----------------------------------------------------------------
-- 14. Realtime publication
-- ----------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE public.customers;
ALTER PUBLICATION supabase_realtime ADD TABLE public.invoices;
ALTER PUBLICATION supabase_realtime ADD TABLE public.invoice_payments;
