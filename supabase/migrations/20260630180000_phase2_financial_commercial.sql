-- Phase 2: Financial control & commercial intelligence

-- ── Customer credit limits ───────────────────────────────────────────────────
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS credit_limit_usd numeric(18, 4);

COMMENT ON COLUMN public.customers.credit_limit_usd IS
  'Maximum open AR (USD-equiv) before invoice conversion is blocked unless admin override.';

ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS wholesale_credit_override_code text;

UPDATE public.system_settings
SET wholesale_credit_override_code = COALESCE(wholesale_credit_override_code, 'WHOLESALE-OVERRIDE-2026')
WHERE id = 1;

-- ── Custody deposit clearance audit (invoice ↔ journal) ──────────────────────
INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Rep Cash Custody (USD)', 'liability', 'USD', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Rep Cash Custody (USD)' AND is_system = true);

INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Rep Cash Custody (SSP)', 'liability', 'SSP', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Rep Cash Custody (SSP)' AND is_system = true);

CREATE TABLE IF NOT EXISTS public.custody_deposit_clearances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rep_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id),
  journal_entry_id uuid NOT NULL REFERENCES public.journal_entries(id),
  amount_usd numeric(18, 4) NOT NULL DEFAULT 0,
  amount_ssp numeric(18, 4) NOT NULL DEFAULT 0,
  deposit_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  cleared_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS custody_deposit_clearances_rep_idx
  ON public.custody_deposit_clearances (rep_profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS custody_deposit_clearances_invoice_idx
  ON public.custody_deposit_clearances (invoice_id);

ALTER TABLE public.custody_deposit_clearances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS authenticated_all ON public.custody_deposit_clearances;
CREATE POLICY authenticated_all ON public.custody_deposit_clearances
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Invoice line kind for $0 bonus rows
ALTER TABLE public.invoice_line_items
  ADD COLUMN IF NOT EXISTS line_kind text NOT NULL DEFAULT 'sale';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'invoice_line_items_line_kind_check'
  ) THEN
    ALTER TABLE public.invoice_line_items
      ADD CONSTRAINT invoice_line_items_line_kind_check
      CHECK (line_kind IN ('sale', 'bonus'));
  END IF;
END $$;

-- ── Clear rep custody → main cashbook (triple-entry: custody + cashbook + journal) ─
CREATE OR REPLACE FUNCTION public.clear_rep_custody_deposit(
  p_rep_profile_id uuid,
  p_deposit_date date DEFAULT CURRENT_DATE,
  p_lines jsonb DEFAULT '[]'::jsonb,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_line jsonb;
  v_invoice_id uuid;
  v_usd numeric;
  v_ssp numeric;
  v_total_usd numeric := 0;
  v_total_ssp numeric := 0;
  v_custody_usd numeric;
  v_custody_ssp numeric;
  v_je_id uuid;
  v_bal_next numeric;
  v_cash_usd uuid;
  v_cash_ssp uuid;
  v_custody_acct_usd uuid;
  v_custody_acct_ssp uuid;
  v_clearances int := 0;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant', 'accountant', 'admin', 'ceo') THEN
    RAISE EXCEPTION 'Permission denied: only finance roles may confirm custody deposits';
  END IF;

  IF jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'At least one invoice allocation line is required';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_usd := COALESCE((v_line->>'amount_usd')::numeric, 0);
    v_ssp := COALESCE((v_line->>'amount_ssp')::numeric, 0);
    IF v_usd < 0 OR v_ssp < 0 THEN
      RAISE EXCEPTION 'Amounts must be non-negative';
    END IF;
    IF v_usd = 0 AND v_ssp = 0 THEN
      RAISE EXCEPTION 'Each line must have USD or SSP amount';
    END IF;
    v_total_usd := v_total_usd + v_usd;
    v_total_ssp := v_total_ssp + v_ssp;
  END LOOP;

  SELECT COALESCE(balance, 0) INTO v_custody_usd
  FROM public.custody_balances WHERE profile_id = p_rep_profile_id AND currency = 'USD';
  SELECT COALESCE(balance, 0) INTO v_custody_ssp
  FROM public.custody_balances WHERE profile_id = p_rep_profile_id AND currency = 'SSP';

  IF v_total_usd > COALESCE(v_custody_usd, 0) OR v_total_ssp > COALESCE(v_custody_ssp, 0) THEN
    RAISE EXCEPTION 'Clearance exceeds rep custody balance (USD % / SSP % requested vs % / % held)',
      v_total_usd, v_total_ssp, COALESCE(v_custody_usd, 0), COALESCE(v_custody_ssp, 0);
  END IF;

  SELECT id INTO v_cash_usd FROM public.accounts WHERE name = 'Cash (USD)' AND is_system = true LIMIT 1;
  SELECT id INTO v_cash_ssp FROM public.accounts WHERE name = 'Cash (SSP)' AND is_system = true LIMIT 1;
  SELECT id INTO v_custody_acct_usd FROM public.accounts WHERE name = 'Rep Cash Custody (USD)' AND is_system = true LIMIT 1;
  SELECT id INTO v_custody_acct_ssp FROM public.accounts WHERE name = 'Rep Cash Custody (SSP)' AND is_system = true LIMIT 1;

  INSERT INTO public.journal_entries (transaction_date, description, source_type, source_id, created_by)
  VALUES (
    p_deposit_date,
    'Custody deposit cleared to main cashbook',
    'custody_deposit',
    p_rep_profile_id,
    auth.uid()
  )
  RETURNING id INTO v_je_id;

  IF v_total_usd > 0 THEN
    UPDATE public.custody_balances
    SET balance = balance - v_total_usd, last_updated = now()
    WHERE profile_id = p_rep_profile_id AND currency = 'USD';

    SELECT public.get_next_ledger_balance('cash_usd', p_deposit_date, v_total_usd, 0) INTO v_bal_next;
    INSERT INTO public.cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance, source, source_id, created_by
    ) VALUES (
      'cash_usd', p_deposit_date,
      'Custody deposit — rep cleared to main cashbook',
      v_total_usd, 0, v_bal_next, 'custody', v_je_id, auth.uid()
    );

    INSERT INTO public.journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_usd, v_total_usd, 0, 'Main cashbook deposit (USD)', 'USD');
    INSERT INTO public.journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_custody_acct_usd, 0, v_total_usd, 'Rep custody cleared (USD)', 'USD');
  END IF;

  IF v_total_ssp > 0 THEN
    UPDATE public.custody_balances
    SET balance = balance - v_total_ssp, last_updated = now()
    WHERE profile_id = p_rep_profile_id AND currency = 'SSP';

    SELECT public.get_next_ledger_balance('cash_ssp', p_deposit_date, v_total_ssp, 0) INTO v_bal_next;
    INSERT INTO public.cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance, source, source_id, created_by
    ) VALUES (
      'cash_ssp', p_deposit_date,
      'Custody deposit — rep cleared to main cashbook (SSP)',
      v_total_ssp, 0, v_bal_next, 'custody', v_je_id, auth.uid()
    );

    INSERT INTO public.journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_cash_ssp, v_total_ssp, 0, 'Main cashbook deposit (SSP)', 'SSP');
    INSERT INTO public.journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_custody_acct_ssp, 0, v_total_ssp, 'Rep custody cleared (SSP)', 'SSP');
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_invoice_id := (v_line->>'invoice_id')::uuid;
    v_usd := COALESCE((v_line->>'amount_usd')::numeric, 0);
    v_ssp := COALESCE((v_line->>'amount_ssp')::numeric, 0);
    IF NOT EXISTS (SELECT 1 FROM public.invoices WHERE id = v_invoice_id) THEN
      RAISE EXCEPTION 'Invoice % not found', v_invoice_id;
    END IF;
    INSERT INTO public.custody_deposit_clearances (
      rep_profile_id, invoice_id, journal_entry_id,
      amount_usd, amount_ssp, deposit_date, notes, cleared_by
    ) VALUES (
      p_rep_profile_id, v_invoice_id, v_je_id,
      v_usd, v_ssp, p_deposit_date, p_notes, auth.uid()
    );
    v_clearances := v_clearances + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'journal_entry_id', v_je_id,
    'clearances_logged', v_clearances,
    'total_usd', v_total_usd,
    'total_ssp', v_total_ssp
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.clear_rep_custody_deposit(uuid, date, jsonb, text) TO authenticated;

-- ── FEFO stock allocation for invoice lines (incl. $0 bonus lines) ───────────
CREATE OR REPLACE FUNCTION public.allocate_whole_invoice_inventory_fefo(p_invoice_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_line record;
  v_batch record;
  v_remaining numeric;
  v_alloc numeric;
  v_total_alloc int := 0;
BEGIN
  -- Restore LSU to batches before re-allocating (idempotent re-save).
  UPDATE public.stock_batches b
  SET units_on_hand_lsu = b.units_on_hand_lsu + a.quantity_lsu,
      updated_at = now()
  FROM public.invoice_stock_allocations a
  JOIN public.invoice_line_items li ON li.id = a.invoice_line_id
  WHERE li.invoice_id = p_invoice_id
    AND a.batch_id = b.id;

  DELETE FROM public.invoice_stock_allocations
  WHERE invoice_line_id IN (
    SELECT id FROM public.invoice_line_items WHERE invoice_id = p_invoice_id
  );

  FOR v_line IN
    SELECT * FROM public.invoice_line_items
    WHERE invoice_id = p_invoice_id
      AND quantity > 0
    ORDER BY line_kind, created_at
  LOOP
    v_remaining := v_line.quantity + COALESCE(v_line.bonus_qty_lsu, 0);

    FOR v_batch IN
      SELECT b.*
      FROM public.stock_batches b
      WHERE b.sku_id = v_line.sku_id
        AND b.status = 'available'
        AND b.units_on_hand_lsu > 0
      ORDER BY b.expiry_date ASC NULLS LAST, b.received_at ASC NULLS LAST, b.created_at ASC
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_alloc := LEAST(v_remaining, v_batch.units_on_hand_lsu);
      INSERT INTO public.invoice_stock_allocations (invoice_line_id, batch_id, quantity_lsu)
      VALUES (v_line.id, v_batch.id, v_alloc);
      UPDATE public.stock_batches
      SET units_on_hand_lsu = units_on_hand_lsu - v_alloc, updated_at = now()
      WHERE id = v_batch.id;
      v_remaining := v_remaining - v_alloc;
      v_total_alloc := v_total_alloc + 1;
    END LOOP;

    IF v_remaining > 0.0001 THEN
      RAISE EXCEPTION 'Insufficient FEFO stock for SKU % on invoice % (short % LSU)',
        v_line.sku_id, p_invoice_id, v_remaining;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('invoice_id', p_invoice_id, 'allocations', v_total_alloc);
END;
$$;

GRANT EXECUTE ON FUNCTION public.allocate_whole_invoice_inventory_fefo(uuid) TO authenticated;

-- ── Credit limit hard-stop on document → invoice ─────────────────────────────
CREATE OR REPLACE FUNCTION public.convert_sales_document_to_invoice(
  p_document_id uuid,
  p_invoice_number text DEFAULT NULL,
  p_payment_terms public.invoice_payment_terms DEFAULT 'credit',
  p_admin_override_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc public.sales_documents%ROWTYPE;
  v_cust public.customers%ROWTYPE;
  v_inv_id uuid;
  v_inv_num text;
  v_subtotal numeric := 0;
  v_line record;
  v_outstanding numeric := 0;
  v_override_code text;
  v_rate numeric;
BEGIN
  SELECT * INTO v_doc FROM public.sales_documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;
  IF v_doc.document_type NOT IN ('quotation', 'proforma', 'tax_invoice') THEN
    RAISE EXCEPTION 'Only quotation, proforma, or tax_invoice can convert to invoice';
  END IF;
  IF v_doc.invoice_id IS NOT NULL THEN
    RAISE EXCEPTION 'Document already linked to invoice %', v_doc.invoice_id;
  END IF;

  SELECT * INTO v_cust FROM public.customers WHERE id = v_doc.customer_id;
  IF v_cust.license_expiry IS NOT NULL AND v_cust.license_expiry < CURRENT_DATE THEN
    RAISE EXCEPTION 'REGULATORY_HARD_STOP: Customer license expired on %. Conversion blocked.',
      v_cust.license_expiry
      USING ERRCODE = 'P0001';
  END IF;

  FOR v_line IN
    SELECT * FROM public.sales_document_lines WHERE document_id = p_document_id ORDER BY line_no
  LOOP
    v_subtotal := v_subtotal + COALESCE(v_line.unit_price, 0) * v_line.quantity_lsu
      * (1 - COALESCE(v_line.line_discount_percent, 0) / 100);
  END LOOP;

  IF v_cust.credit_limit_usd IS NOT NULL AND v_cust.credit_limit_usd > 0 THEN
    SELECT COALESCE(SUM(i.balance_due), 0) INTO v_outstanding
    FROM public.invoices i
    WHERE i.customer_id = v_cust.id
      AND i.payment_status NOT IN ('paid', 'written_off');

    v_rate := COALESCE(
      (SELECT rate FROM public.forex_rates ORDER BY effective_date DESC NULLS LAST LIMIT 1),
      1
    );

    IF (v_outstanding + GREATEST(v_subtotal, 0)) > v_cust.credit_limit_usd THEN
      SELECT wholesale_credit_override_code INTO v_override_code
      FROM public.system_settings WHERE id = 1;

      IF v_override_code IS NULL
        OR NULLIF(trim(p_admin_override_code), '') IS NULL
        OR trim(p_admin_override_code) <> v_override_code THEN
        RAISE EXCEPTION
          'CREDIT_LIMIT_HARD_STOP: Outstanding % USD + new invoice % USD exceeds credit limit % USD. Admin override required.',
          round(v_outstanding::numeric, 2),
          round(GREATEST(v_subtotal, 0)::numeric, 2),
          round(v_cust.credit_limit_usd::numeric, 2)
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  v_inv_num := COALESCE(NULLIF(trim(p_invoice_number), ''), v_doc.document_number);

  INSERT INTO public.invoices (
    customer_id,
    invoice_number,
    invoice_date,
    total_amount,
    total_paid,
    payment_status,
    payment_terms,
    currency,
    source,
    created_by
  ) VALUES (
    v_doc.customer_id,
    v_inv_num,
    CURRENT_DATE,
    GREATEST(v_subtotal, 0),
    0,
    'due',
    p_payment_terms,
    v_doc.currency,
    'document_conversion',
    v_doc.created_by
  )
  RETURNING id INTO v_inv_id;

  FOR v_line IN
    SELECT * FROM public.sales_document_lines WHERE document_id = p_document_id ORDER BY line_no
  LOOP
    INSERT INTO public.invoice_line_items (
      invoice_id,
      sku_id,
      quantity,
      sell_uom_code,
      unit_price,
      line_discount_percent,
      line_discount_amount,
      bonus_qty_lsu,
      line_total,
      line_kind
    ) VALUES (
      v_inv_id,
      v_line.sku_id,
      v_line.quantity_lsu,
      v_line.sell_uom_code,
      COALESCE(v_line.unit_price, 0),
      COALESCE(v_line.line_discount_percent, 0),
      0,
      COALESCE(v_line.bonus_qty_lsu, 0),
      COALESCE(v_line.unit_price, 0) * v_line.quantity_lsu
        * (1 - COALESCE(v_line.line_discount_percent, 0) / 100),
      CASE WHEN COALESCE(v_line.bonus_qty_lsu, 0) > 0 AND COALESCE(v_line.unit_price, 0) = 0
        THEN 'bonus' ELSE 'sale' END
    );
  END LOOP;

  PERFORM public.allocate_whole_invoice_inventory_fefo(v_inv_id);

  UPDATE public.sales_documents
  SET
    status = 'converted',
    invoice_id = v_inv_id,
    updated_at = now()
  WHERE id = p_document_id;

  RETURN jsonb_build_object(
    'invoice_id', v_inv_id,
    'invoice_number', v_inv_num,
    'total_amount', v_subtotal
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.convert_sales_document_to_invoice(uuid, text, public.invoice_payment_terms, text) TO authenticated;

-- ── Rep battle leaderboard for admin dashboard ───────────────────────────────
CREATE OR REPLACE FUNCTION public.get_rep_battle_leaderboard()
RETURNS TABLE (
  rep_profile_id uuid,
  full_name text,
  target_usd numeric,
  achieved_usd numeric,
  sales_volume_usd numeric,
  arrears_usd numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH reps AS (
    SELECT p.id AS rep_profile_id, p.full_name
    FROM public.profiles p
    WHERE p.app_role IN ('sales_representative', 'marketing_representative')
      AND p.status = 'active'
  ),
  targets AS (
    SELECT rep_profile_id, COALESCE(SUM(target_usd), 0) AS target_usd
    FROM public.rep_daily_collection_targets
    WHERE target_date = CURRENT_DATE
    GROUP BY rep_profile_id
  ),
  achieved AS (
    SELECT submitted_by AS rep_profile_id,
      COALESCE(SUM(COALESCE(submitted_usd, net_sales_usd, 0)), 0) AS achieved_usd
    FROM public.daily_collections
    WHERE date = CURRENT_DATE
      AND status = 'confirmed'
      AND deleted_at IS NULL
    GROUP BY submitted_by
  ),
  sales AS (
    SELECT created_by AS rep_profile_id,
      COALESCE(SUM(total_amount), 0) AS sales_volume_usd
    FROM public.invoices
    WHERE invoice_date >= date_trunc('month', CURRENT_DATE)::date
      AND created_by IS NOT NULL
    GROUP BY created_by
  ),
  arrears AS (
    SELECT i.created_by AS rep_profile_id,
      COALESCE(SUM(i.balance_due), 0) AS arrears_usd
    FROM public.invoices i
    WHERE i.payment_status IN ('due', 'partial')
      AND i.created_by IS NOT NULL
      AND (
        (i.due_date IS NOT NULL AND i.due_date < CURRENT_DATE)
        OR (CURRENT_DATE - i.invoice_date) > 30
      )
    GROUP BY i.created_by
  )
  SELECT
    r.rep_profile_id,
    r.full_name,
    COALESCE(t.target_usd, 0),
    COALESCE(a.achieved_usd, 0),
    COALESCE(s.sales_volume_usd, 0),
    COALESCE(ar.arrears_usd, 0)
  FROM reps r
  LEFT JOIN targets t ON t.rep_profile_id = r.rep_profile_id
  LEFT JOIN achieved a ON a.rep_profile_id = r.rep_profile_id
  LEFT JOIN sales s ON s.rep_profile_id = r.rep_profile_id
  LEFT JOIN arrears ar ON ar.rep_profile_id = r.rep_profile_id
  ORDER BY COALESCE(a.achieved_usd, 0) DESC, r.full_name;
$$;

GRANT EXECUTE ON FUNCTION public.get_rep_battle_leaderboard() TO authenticated;

-- Rep custody holdings view (alias for reconciliation UI)
CREATE OR REPLACE VIEW public.v_rep_custody_holdings AS
SELECT
  rep_profile_id,
  full_name,
  email,
  app_role,
  custody_usd AS unreconciled_usd,
  custody_ssp AS unreconciled_ssp,
  custody_usd_equiv AS unreconciled_cash_holdings
FROM public.v_cash_in_custody
WHERE custody_usd > 0 OR custody_ssp > 0;

GRANT SELECT ON public.v_rep_custody_holdings TO authenticated;

INSERT INTO public.discount_rules (name, rule_type, min_qty_lsu, discount_amount, is_active)
SELECT 'Bulk $50 off — 50+ LSU', 'bulk_fixed'::public.discount_rule_type, 50::numeric, 50::numeric, true
WHERE NOT EXISTS (SELECT 1 FROM public.discount_rules dr WHERE dr.name = 'Bulk $50 off — 50+ LSU');
