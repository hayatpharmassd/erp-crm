-- USD Anchor & Forex Realization: immutable revenue anchor on SSP payments, clearance, quotes.

-- ── 1. Payment anchor columns (immutable revenue) ────────────────────────────
ALTER TABLE public.invoice_payments
  ADD COLUMN IF NOT EXISTS locked_rate_used numeric(18, 6),
  ADD COLUMN IF NOT EXISTS equivalent_usd_total numeric(18, 6);

COMMENT ON COLUMN public.invoice_payments.locked_rate_used IS
  'SSP per 1 USD locked at payment time (org POS rate lock).';
COMMENT ON COLUMN public.invoice_payments.equivalent_usd_total IS
  'Immutable USD revenue anchor for this payment event.';

ALTER TABLE public.invoice_payment_lines
  ADD COLUMN IF NOT EXISTS amount_ssp numeric(18, 4),
  ADD COLUMN IF NOT EXISTS locked_rate_used numeric(18, 6),
  ADD COLUMN IF NOT EXISTS equivalent_usd_value numeric(18, 6);

COMMENT ON COLUMN public.invoice_payment_lines.equivalent_usd_value IS
  'Immutable functional USD for this line — SSP amount / locked_rate_used.';

-- ── 2. SSP drawer ledger + forex variance ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.forex_variance_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_date date NOT NULL DEFAULT CURRENT_DATE,
  clearance_type text NOT NULL CHECK (clearance_type IN ('exchange', 'expense_implied')),
  ssp_amount numeric(18, 4) NOT NULL,
  sale_rate_avg numeric(18, 6) NOT NULL,
  realized_rate numeric(18, 6),
  usd_at_sale_rate numeric(18, 6) NOT NULL,
  usd_realized numeric(18, 6) NOT NULL,
  variance_usd numeric(18, 6) NOT NULL,
  notes text,
  created_by uuid REFERENCES public.profiles (id),
  register_session_id uuid REFERENCES public.pos_register_sessions (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS forex_variance_ledger_date_idx
  ON public.forex_variance_ledger (business_date DESC);

CREATE TABLE IF NOT EXISTS public.ssp_drawer_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_date date NOT NULL DEFAULT CURRENT_DATE,
  entry_type text NOT NULL CHECK (entry_type IN ('cash_in', 'expense_clear', 'exchange_clear')),
  amount_ssp numeric(18, 4) NOT NULL,
  locked_rate_used numeric(18, 6) NOT NULL,
  equivalent_usd_value numeric(18, 6) NOT NULL,
  register_session_id uuid REFERENCES public.pos_register_sessions (id),
  payment_line_id uuid REFERENCES public.invoice_payment_lines (id),
  expense_id uuid REFERENCES public.expenses (id),
  forex_variance_id uuid REFERENCES public.forex_variance_ledger (id),
  notes text,
  created_by uuid REFERENCES public.profiles (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ssp_drawer_ledger_date_idx
  ON public.ssp_drawer_ledger (business_date DESC, entry_type);

ALTER TABLE public.forex_variance_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ssp_drawer_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY "forex_variance_finance_read" ON public.forex_variance_ledger
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "forex_variance_finance_insert" ON public.forex_variance_ledger
  FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "ssp_drawer_ledger_read" ON public.ssp_drawer_ledger
  FOR SELECT TO authenticated USING (true);

CREATE POLICY "ssp_drawer_ledger_insert" ON public.ssp_drawer_ledger
  FOR INSERT TO authenticated WITH CHECK (true);

-- ── 3. Quotation FX fields ───────────────────────────────────────────────────
ALTER TABLE public.sales_documents
  ADD COLUMN IF NOT EXISTS quote_locked_rate numeric(18, 6),
  ADD COLUMN IF NOT EXISTS quote_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS payable_ssp_total numeric(18, 4);

COMMENT ON COLUMN public.sales_documents.payable_ssp_total IS
  'Total payable in SSP at quote_locked_rate (USD total * rate).';

-- ── 4. Resolve locked rate for payments ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.resolve_locked_rate_for_payment(p_override numeric DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate numeric;
  v_guard jsonb;
BEGIN
  IF p_override IS NOT NULL AND p_override > 0 THEN
    RETURN p_override;
  END IF;

  SELECT ssp_per_usd INTO v_rate
  FROM public.commercial_daily_rate_locks
  WHERE lock_date = CURRENT_DATE;

  IF v_rate IS NOT NULL AND v_rate > 0 THEN
    RETURN v_rate;
  END IF;

  v_guard := public.get_pos_currency_guard();
  v_rate := (v_guard->>'locked_rate')::numeric;
  IF v_rate IS NOT NULL AND v_rate > 0 THEN
    RETURN v_rate;
  END IF;

  SELECT rate INTO v_rate
  FROM public.forex_rates
  ORDER BY effective_date DESC NULLS LAST, created_at DESC
  LIMIT 1;

  RETURN v_rate;
END;
$$;

-- ── 5. Apply USD anchor to payment line + drawer ───────────────────────────────
CREATE OR REPLACE FUNCTION public.apply_payment_usd_anchor(
  p_payment_line_id uuid,
  p_currency text,
  p_amount_applied numeric,
  p_locked_rate numeric DEFAULT NULL,
  p_register_session_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate numeric;
  v_ssp numeric := 0;
  v_usd numeric := 0;
  v_line public.invoice_payment_lines%ROWTYPE;
BEGIN
  v_rate := public.resolve_locked_rate_for_payment(p_locked_rate);
  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'Locked exchange rate required for USD anchor';
  END IF;

  IF upper(trim(coalesce(p_currency, 'USD'))) = 'SSP' THEN
    v_ssp := p_amount_applied;
    v_usd := round(v_ssp / v_rate, 6);
  ELSE
    v_usd := p_amount_applied;
    v_ssp := round(v_usd * v_rate, 4);
  END IF;

  UPDATE public.invoice_payment_lines
  SET
    amount_ssp = v_ssp,
    locked_rate_used = v_rate,
    equivalent_usd_value = v_usd
  WHERE id = p_payment_line_id
  RETURNING * INTO v_line;

  IF upper(trim(coalesce(p_currency, 'USD'))) = 'SSP' AND v_ssp > 0 THEN
    INSERT INTO public.ssp_drawer_ledger (
      entry_type, amount_ssp, locked_rate_used, equivalent_usd_value,
      register_session_id, payment_line_id, created_by
    ) VALUES (
      'cash_in', v_ssp, v_rate, v_usd,
      p_register_session_id, p_payment_line_id, auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'amount_ssp', v_ssp,
    'locked_rate_used', v_rate,
    'equivalent_usd_value', v_usd
  );
END;
$$;

-- ── 6. SSP drawer snapshot + unrealized risk ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_ssp_drawer_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ssp numeric;
  v_usd_anchor numeric;
  v_sale_rate numeric;
  v_locked numeric;
  v_usd_at_market numeric;
  v_stress_rate numeric;
  v_risk_5pct numeric;
BEGIN
  SELECT
    coalesce(sum(amount_ssp), 0),
    coalesce(sum(equivalent_usd_value), 0)
  INTO v_ssp, v_usd_anchor
  FROM public.ssp_drawer_ledger
  WHERE business_date = CURRENT_DATE;

  v_sale_rate := CASE WHEN v_ssp > 0 THEN v_usd_anchor / v_ssp ELSE NULL END;
  v_locked := public.resolve_locked_rate_for_payment(NULL);

  IF v_ssp > 0 AND v_sale_rate > 0 AND v_locked > 0 THEN
    v_usd_at_market := v_ssp / v_locked;
    v_stress_rate := v_locked * 1.05;
    v_risk_5pct := round((v_ssp / v_sale_rate) - (v_ssp / v_stress_rate), 2);
  ELSE
    v_usd_at_market := 0;
    v_risk_5pct := 0;
  END IF;

  RETURN jsonb_build_object(
    'ssp_in_drawer', v_ssp,
    'usd_anchor_in_drawer', v_usd_anchor,
    'weighted_sale_rate', v_sale_rate,
    'locked_rate_today', v_locked,
    'usd_value_at_locked_rate', v_usd_at_market,
    'unrealized_forex_risk_5pct', greatest(v_risk_5pct, 0)
  );
END;
$$;

-- ── 7. Clear SSP — business expense ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.clear_ssp_drawer_expense(
  p_amount_ssp numeric,
  p_description text,
  p_expense_category text DEFAULT 'Operations',
  p_register_session_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_ssp_bal numeric;
  v_sale_rate numeric;
  v_expense_usd numeric;
  v_expense_id uuid;
  v_ledger_id uuid;
  v_reg uuid;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('cashier', 'wholesale_manager', 'accountant', 'admin', 'ceo', 'operations_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;
  IF p_amount_ssp IS NULL OR p_amount_ssp <= 0 THEN
    RAISE EXCEPTION 'SSP amount must be positive';
  END IF;

  SELECT
    coalesce(sum(amount_ssp), 0),
    CASE WHEN coalesce(sum(amount_ssp), 0) > 0
      THEN coalesce(sum(equivalent_usd_value), 0) / sum(amount_ssp) END
  INTO v_ssp_bal, v_sale_rate
  FROM public.ssp_drawer_ledger
  WHERE business_date = CURRENT_DATE;

  IF v_ssp_bal < p_amount_ssp THEN
    RAISE EXCEPTION 'Insufficient SSP in drawer (have %, need %)', v_ssp_bal, p_amount_ssp;
  END IF;
  IF v_sale_rate IS NULL OR v_sale_rate <= 0 THEN
    RAISE EXCEPTION 'No weighted sale rate — record SSP cash receipts first';
  END IF;

  v_expense_usd := round(p_amount_ssp / v_sale_rate, 2);
  v_reg := coalesce(p_register_session_id, public._pos_active_register_id());

  INSERT INTO public.expenses (
    date, description, amount, currency, category, status, submitted_by
  ) VALUES (
    CURRENT_DATE,
    coalesce(p_description, 'SSP drawer clearance (expense)'),
    v_expense_usd,
    'USD',
    coalesce(p_expense_category, 'Operations'),
    'approved',
    auth.uid()
  )
  RETURNING id INTO v_expense_id;

  INSERT INTO public.ssp_drawer_ledger (
    entry_type, amount_ssp, locked_rate_used, equivalent_usd_value,
    register_session_id, expense_id, notes, created_by
  ) VALUES (
    'expense_clear', -p_amount_ssp, v_sale_rate, -v_expense_usd,
    v_reg, v_expense_id, p_description, auth.uid()
  )
  RETURNING id INTO v_ledger_id;

  RETURN jsonb_build_object(
    'expense_id', v_expense_id,
    'ledger_id', v_ledger_id,
    'expense_usd', v_expense_usd,
    'sale_rate_used', v_sale_rate,
    'amount_ssp', p_amount_ssp
  );
END;
$$;

-- ── 8. Clear SSP — currency exchange ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.clear_ssp_drawer_exchange(
  p_amount_ssp numeric,
  p_usd_received numeric,
  p_notes text DEFAULT NULL,
  p_register_session_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_ssp_bal numeric;
  v_sale_rate numeric;
  v_usd_at_sale numeric;
  v_realized_rate numeric;
  v_variance numeric;
  v_fv_id uuid;
  v_ledger_id uuid;
  v_reg uuid;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('cashier', 'wholesale_manager', 'accountant', 'admin', 'ceo', 'operations_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;
  IF p_amount_ssp IS NULL OR p_amount_ssp <= 0 OR p_usd_received IS NULL OR p_usd_received <= 0 THEN
    RAISE EXCEPTION 'SSP and USD received must be positive';
  END IF;

  SELECT
    coalesce(sum(amount_ssp), 0),
    CASE WHEN coalesce(sum(amount_ssp), 0) > 0
      THEN coalesce(sum(equivalent_usd_value), 0) / sum(amount_ssp) END
  INTO v_ssp_bal, v_sale_rate
  FROM public.ssp_drawer_ledger
  WHERE business_date = CURRENT_DATE;

  IF v_ssp_bal < p_amount_ssp THEN
    RAISE EXCEPTION 'Insufficient SSP in drawer';
  END IF;
  IF v_sale_rate IS NULL OR v_sale_rate <= 0 THEN
    RAISE EXCEPTION 'No weighted sale rate in drawer';
  END IF;

  v_usd_at_sale := round(p_amount_ssp / v_sale_rate, 6);
  v_realized_rate := round(p_amount_ssp / p_usd_received, 6);
  v_variance := round(p_usd_received - v_usd_at_sale, 6);
  v_reg := coalesce(p_register_session_id, public._pos_active_register_id());

  INSERT INTO public.forex_variance_ledger (
    clearance_type, ssp_amount, sale_rate_avg, realized_rate,
    usd_at_sale_rate, usd_realized, variance_usd, notes, created_by, register_session_id
  ) VALUES (
    'exchange', p_amount_ssp, v_sale_rate, v_realized_rate,
    v_usd_at_sale, p_usd_received, v_variance, p_notes, auth.uid(), v_reg
  )
  RETURNING id INTO v_fv_id;

  INSERT INTO public.ssp_drawer_ledger (
    entry_type, amount_ssp, locked_rate_used, equivalent_usd_value,
    register_session_id, forex_variance_id, notes, created_by
  ) VALUES (
    'exchange_clear', -p_amount_ssp, v_realized_rate, -p_usd_received,
    v_reg, v_fv_id, p_notes, auth.uid()
  )
  RETURNING id INTO v_ledger_id;

  RETURN jsonb_build_object(
    'forex_variance_id', v_fv_id,
    'ledger_id', v_ledger_id,
    'sale_rate_avg', v_sale_rate,
    'realized_rate', v_realized_rate,
    'usd_at_sale_rate', v_usd_at_sale,
    'usd_received', p_usd_received,
    'forex_gain_loss_usd', v_variance
  );
END;
$$;

-- ── 9. Refresh quotation SSP payable + expiry ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.refresh_sales_document_quote_fx(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc public.sales_documents%ROWTYPE;
  v_rate numeric;
  v_hours int := 4;
BEGIN
  SELECT * INTO v_doc FROM public.sales_documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;
  IF v_doc.document_type NOT IN ('quotation', 'proforma') THEN
    RETURN jsonb_build_object('skipped', true);
  END IF;

  v_rate := public.resolve_locked_rate_for_payment(NULL);
  IF v_rate IS NULL OR v_rate <= 0 THEN
    RAISE EXCEPTION 'Live rate lock required before quoting in SSP';
  END IF;

  UPDATE public.sales_documents
  SET
    quote_locked_rate = v_rate,
    quote_expires_at = now() + (v_hours || ' hours')::interval,
    payable_ssp_total = round(v_doc.total_amount * v_rate, 2),
    updated_at = now()
  WHERE id = p_document_id;

  RETURN jsonb_build_object(
    'quote_locked_rate', v_rate,
    'quote_expires_at', now() + (v_hours || ' hours')::interval,
    'payable_ssp_total', round(v_doc.total_amount * v_rate, 2),
    'total_usd', v_doc.total_amount
  );
END;
$$;

-- ── 10. Patch confirm_pos_cash_received for USD anchor ─────────────────────────
CREATE OR REPLACE FUNCTION public.confirm_pos_cash_received(p_order_ref text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg_id uuid;
  v_ord public.pos_gate_orders%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_payment_id uuid;
  v_paid numeric;
  v_line_id uuid;
  v_anchor jsonb;
  v_equiv_usd numeric;
  v_rate numeric;
BEGIN
  IF NOT public._pos_is_cashier() AND public._pos_role() NOT IN ('admin', 'ceo') THEN
    RAISE EXCEPTION 'Only cashiers can confirm cash';
  END IF;

  v_reg_id := public._pos_active_register_id();
  IF v_reg_id IS NULL THEN
    RAISE EXCEPTION 'Open register first (zero-start protocol)';
  END IF;

  SELECT * INTO v_ord
  FROM public.pos_gate_orders
  WHERE order_ref = trim(p_order_ref)
    AND status = 'awaiting_payment'
    AND settlement_type = 'cash';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or not awaiting cash payment';
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_ord.invoice_id FOR UPDATE;
  v_paid := v_inv.total_amount;
  v_rate := public.resolve_locked_rate_for_payment(v_ord.locked_rate);

  INSERT INTO public.invoice_payments (
    payment_date, collected_by, collector_name,
    total_amount_usd, total_amount_ssp, status,
    locked_rate_used, equivalent_usd_total
  ) VALUES (
    CURRENT_DATE, auth.uid(),
    (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    CASE WHEN v_ord.currency = 'USD' THEN v_paid ELSE 0 END,
    CASE WHEN v_ord.currency = 'SSP' THEN v_paid ELSE 0 END,
    'confirmed',
    v_rate,
    CASE WHEN v_ord.currency = 'SSP' THEN round(v_paid / v_rate, 6) ELSE v_paid END
  )
  RETURNING id INTO v_payment_id;

  INSERT INTO public.invoice_payment_lines (payment_id, invoice_id, amount_applied, currency)
  VALUES (v_payment_id, v_inv.id, v_paid, v_ord.currency)
  RETURNING id INTO v_line_id;

  v_anchor := public.apply_payment_usd_anchor(
    v_line_id, v_ord.currency, v_paid, v_rate, v_reg_id
  );
  v_equiv_usd := (v_anchor->>'equivalent_usd_value')::numeric;

  UPDATE public.invoices
  SET
    total_paid = v_paid,
    payment_status = 'paid',
    exchange_rate_used = v_rate,
    spot_exchange_rate = CASE WHEN v_ord.currency = 'SSP' THEN v_rate ELSE spot_exchange_rate END,
    updated_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.custody_balances (profile_id, currency, balance)
  VALUES (auth.uid(), v_ord.currency, v_paid)
  ON CONFLICT (profile_id, currency)
  DO UPDATE SET balance = public.custody_balances.balance + EXCLUDED.balance, last_updated = now();

  UPDATE public.pos_gate_orders
  SET status = 'paid_released', register_session_id = v_reg_id,
      paid_at = now(), paid_by_cashier_id = auth.uid(),
      print_released_at = now(), is_new_pulse = false
  WHERE id = v_ord.id;

  UPDATE public.pos_register_sessions
  SET
    gross_sales_usd = gross_sales_usd + v_equiv_usd,
    gross_sales_ssp = gross_sales_ssp + CASE WHEN v_ord.currency = 'SSP' THEN v_paid ELSE 0 END,
    net_cash_usd = net_cash_usd + v_equiv_usd,
    net_cash_ssp = net_cash_ssp + CASE WHEN v_ord.currency = 'SSP' THEN v_paid ELSE 0 END
  WHERE id = v_reg_id;

  RETURN jsonb_build_object(
    'ok', true,
    'order_ref', v_ord.order_ref,
    'receipt_slug', v_inv.receipt_slug,
    'print_manifest', v_ord.print_manifest,
    'print_delivery_note', v_ord.print_delivery_note,
    'print_released', true,
    'packing_url', '/warehouse/packing?invoice=' || v_inv.id::text,
    'invoice_number', v_inv.invoice_number,
    'equivalent_usd_value', v_equiv_usd,
    'locked_rate_used', v_rate
  );
END;
$$;

-- ── 11. Manager god-view: unrealized forex risk ────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_pos_manager_god_view(p_business_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_date date := coalesce(p_business_date, CURRENT_DATE);
  v_stats jsonb;
  v_history jsonb;
  v_guard jsonb;
  v_forex jsonb;
BEGIN
  IF NOT public._pos_is_manager() THEN
    RAISE EXCEPTION 'Manager access only';
  END IF;

  v_guard := public.get_pos_currency_guard();
  v_forex := public.get_ssp_drawer_snapshot();

  SELECT jsonb_build_object(
    'gross_sales_usd', coalesce(sum(gross_sales_usd), 0),
    'gross_sales_ssp', coalesce(sum(gross_sales_ssp), 0),
    'net_cash_usd', coalesce(sum(net_cash_usd), 0),
    'awaiting_cash', (
      SELECT count(*) FROM public.pos_gate_orders
      WHERE status = 'awaiting_payment' AND created_at::date = v_date
    ),
    'paid_released', (
      SELECT count(*) FROM public.pos_gate_orders
      WHERE status = 'paid_released' AND created_at::date = v_date
    )
  )
  INTO v_stats
  FROM public.pos_register_sessions
  WHERE business_date = v_date;

  SELECT coalesce(jsonb_agg(row_to_json(h)::jsonb ORDER BY h.business_date DESC), '[]'::jsonb)
  INTO v_history
  FROM (
    SELECT business_date, cashier_id, gross_sales_usd, net_cash_usd, net_cash_ssp,
           bank_transfer_due_usd, status::text AS status,
           (SELECT full_name FROM public.profiles WHERE id = cashier_id) AS cashier_name
    FROM public.pos_register_sessions
    WHERE business_date < CURRENT_DATE
    ORDER BY business_date DESC
    LIMIT 60
  ) h;

  RETURN jsonb_build_object(
    'business_date', v_date,
    'currency_guard', v_guard,
    'today_stats', v_stats,
    'archived_registers', v_history,
    'forex_risk', v_forex
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_locked_rate_for_payment(numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_payment_usd_anchor(uuid, text, numeric, numeric, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_ssp_drawer_snapshot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_ssp_drawer_expense(numeric, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_ssp_drawer_exchange(numeric, numeric, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_sales_document_quote_fx(uuid) TO authenticated;

-- ── 12. Patch create_quick_pos_sale — USD anchor on SSP cash ───────────────────
CREATE OR REPLACE FUNCTION public.create_quick_pos_sale(
  p_customer_id uuid,
  p_lines jsonb,
  p_payment_mode text,
  p_amount_paid numeric DEFAULT 0,
  p_currency text DEFAULT 'USD',
  p_invoice_number text DEFAULT NULL,
  p_collected_by uuid DEFAULT NULL,
  p_locked_rate numeric DEFAULT NULL,
  p_cart_discount_percent numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_guard jsonb;
  v_inv_id uuid;
  v_inv_num text;
  v_receipt_slug text;
  v_sig text;
  v_line jsonb;
  v_total numeric := 0;
  v_gross numeric;
  v_paid numeric := 0;
  v_collector uuid;
  v_payment_id uuid;
  v_line_id uuid;
  v_cur text;
  v_rate numeric;
  v_anchor jsonb;
  v_equiv_usd numeric := NULL;
  v_mode text := lower(trim(coalesce(p_payment_mode, 'credit')));
  v_discount_pct numeric := greatest(coalesce(p_cart_discount_percent, 0), 0);
  v_locked numeric;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN (
    'sales_representative', 'marketing_representative', 'wholesale_manager',
    'store_manager', 'accounting_assistant', 'accountant', 'admin', 'ceo'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  v_guard := public.get_pos_currency_guard();
  IF NOT coalesce((v_guard->>'sales_allowed')::boolean, false) THEN
    RAISE EXCEPTION 'POS blocked: daily SSP/USD rate must be confirmed by admin (stale or missing lock)';
  END IF;

  v_locked := coalesce(nullif(p_locked_rate, 0), (v_guard->>'locked_rate')::numeric);
  IF v_locked IS NULL OR v_locked <= 0 THEN
    RAISE EXCEPTION 'Locked exchange rate required for POS';
  END IF;

  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Cart is empty';
  END IF;

  v_collector := coalesce(p_collected_by, auth.uid());
  v_inv_num := coalesce(nullif(trim(p_invoice_number), ''), 'QS-' || to_char(now(), 'YYYYMMDD-HH24MISS'));
  v_receipt_slug := public.generate_public_ref('rc');
  v_cur := coalesce(nullif(trim(p_currency), ''), 'USD');

  IF EXISTS (SELECT 1 FROM public.invoices WHERE invoice_number = v_inv_num AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Invoice number % already exists', v_inv_num;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_gross := coalesce((v_line->>'line_total')::numeric, 0);
    IF v_discount_pct > 0 THEN
      v_gross := v_gross * (1 - v_discount_pct / 100.0);
    END IF;
    v_total := v_total + v_gross;
  END LOOP;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Invoice total must be positive';
  END IF;

  IF v_mode = 'cash' THEN
    v_paid := v_total;
  ELSIF v_mode = 'partial' THEN
    v_paid := greatest(coalesce(p_amount_paid, 0), 0);
    IF v_paid <= 0 OR v_paid >= v_total THEN
      RAISE EXCEPTION 'Partial payment must be between 0 and total';
    END IF;
  ELSE
    v_paid := 0;
    v_mode := 'credit';
  END IF;

  v_sig := public.compute_receipt_verification_sig(gen_random_uuid(), v_total);

  INSERT INTO public.invoices (
    customer_id, invoice_number, invoice_date, due_date,
    total_amount, total_paid, payment_status, currency,
    source, created_by, payment_terms,
    receipt_slug, exchange_rate_used
  ) VALUES (
    p_customer_id, v_inv_num, CURRENT_DATE, CURRENT_DATE + 30,
    v_total,
    CASE WHEN v_mode = 'cash' THEN v_total ELSE v_paid END,
    CASE WHEN v_mode = 'cash' THEN 'paid' WHEN v_paid > 0 THEN 'partial' ELSE 'due' END,
    v_cur, 'manual', v_collector,
    CASE v_mode WHEN 'cash' THEN 'cash'::public.invoice_payment_terms
         WHEN 'partial' THEN 'partial'::public.invoice_payment_terms
         ELSE 'credit'::public.invoice_payment_terms END,
    v_receipt_slug, v_locked
  )
  RETURNING id INTO v_inv_id;

  v_sig := public.compute_receipt_verification_sig(v_inv_id, v_total);
  UPDATE public.invoices SET receipt_verification_sig = v_sig WHERE id = v_inv_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_gross := coalesce((v_line->>'line_total')::numeric, 0);
    IF v_discount_pct > 0 THEN
      v_gross := round(v_gross * (1 - v_discount_pct / 100.0), 4);
    END IF;
    INSERT INTO public.invoice_line_items (
      invoice_id, sku_id, quantity, sell_uom_code, unit_price,
      line_discount_percent, line_discount_amount, bonus_qty_lsu, line_total, line_kind
    ) VALUES (
      v_inv_id, (v_line->>'sku_id')::uuid,
      coalesce((v_line->>'quantity')::numeric, 1),
      coalesce(v_line->>'sell_uom_code', 'LSU'),
      coalesce((v_line->>'unit_price')::numeric, 0),
      v_discount_pct, 0, 0, v_gross, 'sale'
    );
  END LOOP;

  PERFORM public.allocate_whole_invoice_inventory_fefo(v_inv_id);

  IF v_paid > 0 THEN
    v_rate := public.resolve_locked_rate_for_payment(v_locked);

    INSERT INTO public.invoice_payments (
      payment_date, collected_by, collector_name,
      total_amount_usd, total_amount_ssp, status,
      locked_rate_used, equivalent_usd_total
    ) VALUES (
      CURRENT_DATE, v_collector,
      (SELECT full_name FROM public.profiles WHERE id = v_collector),
      CASE WHEN v_cur = 'USD' THEN v_paid ELSE 0 END,
      CASE WHEN v_cur = 'SSP' THEN v_paid ELSE 0 END,
      'confirmed',
      v_rate,
      CASE WHEN v_cur = 'SSP' THEN round(v_paid / v_rate, 6) ELSE v_paid END
    )
    RETURNING id INTO v_payment_id;

    INSERT INTO public.invoice_payment_lines (payment_id, invoice_id, amount_applied, currency)
    VALUES (v_payment_id, v_inv_id, v_paid, v_cur)
    RETURNING id INTO v_line_id;

    v_anchor := public.apply_payment_usd_anchor(v_line_id, v_cur, v_paid, v_rate, NULL);
    v_equiv_usd := (v_anchor->>'equivalent_usd_value')::numeric;

    IF v_collector IS NOT NULL THEN
      INSERT INTO public.custody_balances (profile_id, currency, balance)
      VALUES (v_collector, v_cur, v_paid)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = public.custody_balances.balance + EXCLUDED.balance, last_updated = now();
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'invoice_id', v_inv_id,
    'invoice_number', v_inv_num,
    'receipt_slug', v_receipt_slug,
    'total_amount', v_total,
    'total_paid', CASE WHEN v_mode = 'cash' THEN v_total ELSE v_paid END,
    'payment_mode', v_mode,
    'locked_rate', v_locked,
    'verification_sig', v_sig,
    'equivalent_usd_value', v_equiv_usd
  );
END;
$$;
