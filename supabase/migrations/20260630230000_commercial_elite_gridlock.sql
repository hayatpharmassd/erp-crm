-- Commercial elite: POS rate lock, receipt verification, security overrides, parked sales.

-- ── 1. Receipt slug + verification secret ─────────────────────────────────────
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS receipt_slug text,
  ADD COLUMN IF NOT EXISTS receipt_verification_sig text;

CREATE UNIQUE INDEX IF NOT EXISTS invoices_receipt_slug_uidx
  ON public.invoices (receipt_slug)
  WHERE receipt_slug IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS receipt_hmac_secret text;

UPDATE public.system_settings
SET receipt_hmac_secret = coalesce(
  receipt_hmac_secret,
  encode(extensions.gen_random_bytes(32), 'hex')
)
WHERE id = 1;

-- ── 2. Daily POS rate lock ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.commercial_daily_rate_locks (
  lock_date date PRIMARY KEY,
  ssp_per_usd numeric NOT NULL CHECK (ssp_per_usd > 0),
  forex_rate_id uuid REFERENCES public.forex_rates (id),
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid REFERENCES public.profiles (id)
);

COMMENT ON TABLE public.commercial_daily_rate_locks IS
  'Admin-confirmed SSP/USD rate for POS; sales blocked when stale (>12h since last forex update).';

ALTER TABLE public.commercial_daily_rate_locks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "commercial_rate_locks_select_auth"
  ON public.commercial_daily_rate_locks FOR SELECT TO authenticated USING (true);

-- ── 3. Security audit logs ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.security_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.profiles (id),
  action text NOT NULL,
  target_type text,
  target_id uuid,
  reason text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS security_audit_logs_created_at_idx
  ON public.security_audit_logs (created_at DESC);

COMMENT ON TABLE public.security_audit_logs IS
  'Immutable admin security overrides (discount gridlock, paid invoice delete, etc.).';

ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "security_audit_logs_select_finance"
  ON public.security_audit_logs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.app_role IN ('admin', 'ceo', 'auditor', 'accountant')
    )
  );

-- ── 4. Parked / draft sales ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.draft_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  park_ref text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES public.profiles (id) DEFAULT auth.uid(),
  customer_id uuid REFERENCES public.customers (id),
  cart_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  payment_mode text NOT NULL DEFAULT 'cash',
  currency text NOT NULL DEFAULT 'USD',
  partial_paid numeric NOT NULL DEFAULT 0,
  cart_discount_percent numeric NOT NULL DEFAULT 0,
  label text,
  parked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS draft_sales_created_by_idx
  ON public.draft_sales (created_by, parked_at DESC);

ALTER TABLE public.draft_sales ENABLE ROW LEVEL SECURITY;

CREATE POLICY "draft_sales_own_all"
  ON public.draft_sales FOR ALL TO authenticated
  USING (created_by = auth.uid())
  WITH CHECK (created_by = auth.uid());

-- ── 5. Helpers ─────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.generate_public_ref(p_prefix text DEFAULT 'R')
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = public
AS $$
  SELECT p_prefix || lower(encode(extensions.gen_random_bytes(8), 'hex'));
$$;

CREATE OR REPLACE FUNCTION public.compute_receipt_verification_sig(
  p_invoice_id uuid,
  p_total_amount numeric
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret text;
  v_payload text;
BEGIN
  SELECT receipt_hmac_secret INTO v_secret FROM public.system_settings WHERE id = 1;
  IF v_secret IS NULL OR length(trim(v_secret)) < 16 THEN
    RAISE EXCEPTION 'Receipt signing not configured';
  END IF;
  v_payload := p_invoice_id::text || '|' || trim(to_char(p_total_amount, 'FM999999990.00'));
  RETURN encode(extensions.digest(v_payload || v_secret, 'sha256'), 'hex');
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pos_currency_guard()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_last_forex timestamptz;
  v_locked_rate numeric;
  v_lock_at timestamptz;
  v_hours numeric;
  v_sales_allowed boolean;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();

  SELECT max(created_at) INTO v_last_forex FROM public.forex_rates;

  SELECT l.ssp_per_usd, l.confirmed_at
  INTO v_locked_rate, v_lock_at
  FROM public.commercial_daily_rate_locks l
  WHERE l.lock_date = CURRENT_DATE;

  IF v_locked_rate IS NULL THEN
    SELECT rate INTO v_locked_rate
    FROM public.forex_rates
    WHERE effective_date = CURRENT_DATE
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  v_hours := CASE
    WHEN v_last_forex IS NULL THEN 999
    ELSE extract(epoch FROM (now() - v_last_forex)) / 3600.0
  END;

  v_sales_allowed := v_locked_rate IS NOT NULL
    AND v_last_forex IS NOT NULL
    AND v_last_forex >= (now() - interval '12 hours')
    AND EXISTS (
      SELECT 1 FROM public.commercial_daily_rate_locks
      WHERE lock_date = CURRENT_DATE
    );

  RETURN jsonb_build_object(
    'sales_allowed', v_sales_allowed,
    'locked_rate', v_locked_rate,
    'last_forex_updated_at', v_last_forex,
    'lock_confirmed_at', v_lock_at,
    'hours_since_forex_update', round(v_hours::numeric, 2),
    'needs_admin_confirm', NOT v_sales_allowed,
    'can_confirm_rate', v_role IN ('admin', 'ceo', 'operations_manager', 'accountant')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_pos_daily_rate(
  p_rate numeric,
  p_source_note text DEFAULT 'POS daily rate lock'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_forex_id uuid;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('admin', 'ceo', 'operations_manager', 'accountant') THEN
    RAISE EXCEPTION 'Only finance admins can confirm the daily POS rate';
  END IF;
  IF p_rate IS NULL OR p_rate <= 0 THEN
    RAISE EXCEPTION 'Rate must be positive';
  END IF;

  INSERT INTO public.forex_rates (rate, effective_date, set_by, source_note)
  VALUES (p_rate, CURRENT_DATE, auth.uid(), coalesce(p_source_note, 'POS daily rate lock'))
  ON CONFLICT (effective_date)
  DO UPDATE SET
    rate = EXCLUDED.rate,
    set_by = EXCLUDED.set_by,
    source_note = EXCLUDED.source_note,
    created_at = now()
  RETURNING id INTO v_forex_id;

  INSERT INTO public.commercial_daily_rate_locks (
    lock_date, ssp_per_usd, forex_rate_id, confirmed_by, confirmed_at
  ) VALUES (
    CURRENT_DATE, p_rate, v_forex_id, auth.uid(), now()
  )
  ON CONFLICT (lock_date)
  DO UPDATE SET
    ssp_per_usd = EXCLUDED.ssp_per_usd,
    forex_rate_id = EXCLUDED.forex_rate_id,
    confirmed_by = EXCLUDED.confirmed_by,
    confirmed_at = now();

  RETURN jsonb_build_object('ok', true, 'locked_rate', p_rate, 'lock_date', CURRENT_DATE);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_security_override(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_id uuid;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('admin', 'ceo') THEN
    RAISE EXCEPTION 'Security override requires admin or CEO role';
  END IF;
  IF length(trim(coalesce(p_reason, ''))) < 8 THEN
    RAISE EXCEPTION 'Override reason must be at least 8 characters';
  END IF;

  INSERT INTO public.security_audit_logs (
    admin_id, action, target_type, target_id, reason, metadata
  ) VALUES (
    auth.uid(),
    trim(p_action),
    nullif(trim(p_target_type), ''),
    p_target_id,
    trim(p_reason),
    coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_invoice_with_override(
  p_invoice_id uuid,
  p_override_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices%ROWTYPE;
  v_override record;
BEGIN
  SELECT * INTO v_override
  FROM public.security_audit_logs
  WHERE id = p_override_id
    AND admin_id = auth.uid()
    AND action = 'delete_paid_invoice'
    AND target_id = p_invoice_id
    AND created_at >= (now() - interval '10 minutes');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Valid security override required to delete a paid invoice';
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF v_inv.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'Override delete is only for paid invoices';
  END IF;

  UPDATE public.invoices
  SET deleted_at = now(), deleted_by = auth.uid()
  WHERE id = p_invoice_id;
END;
$$;

-- ── 6. Park / retrieve drafts ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.park_draft_sale(
  p_customer_id uuid,
  p_cart_json jsonb,
  p_payment_mode text DEFAULT 'cash',
  p_currency text DEFAULT 'USD',
  p_partial_paid numeric DEFAULT 0,
  p_cart_discount_percent numeric DEFAULT 0,
  p_label text DEFAULT NULL,
  p_park_ref text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ref text := coalesce(nullif(trim(p_park_ref), ''), public.generate_public_ref('pk'));
  v_id uuid;
BEGIN
  INSERT INTO public.draft_sales (
    park_ref, customer_id, cart_json, payment_mode, currency,
    partial_paid, cart_discount_percent, label
  ) VALUES (
    v_ref,
    p_customer_id,
    coalesce(p_cart_json, '[]'::jsonb),
    lower(coalesce(p_payment_mode, 'cash')),
    upper(coalesce(p_currency, 'USD')),
    coalesce(p_partial_paid, 0),
    greatest(coalesce(p_cart_discount_percent, 0), 0),
    p_label
  )
  RETURNING id, park_ref INTO v_id, v_ref;

  RETURN jsonb_build_object('id', v_id, 'park_ref', v_ref);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_parked_draft_sales()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.parked_at DESC), '[]'::jsonb)
  FROM (
    SELECT
      d.id,
      d.park_ref,
      d.customer_id,
      c.name AS customer_name,
      d.payment_mode,
      d.currency,
      d.cart_discount_percent,
      d.label,
      d.parked_at,
      jsonb_array_length(d.cart_json) AS line_count
    FROM public.draft_sales d
    LEFT JOIN public.customers c ON c.id = d.customer_id
    WHERE d.created_by = auth.uid()
    ORDER BY d.parked_at DESC
    LIMIT 50
  ) x;
$$;

CREATE OR REPLACE FUNCTION public.delete_parked_draft(p_park_ref text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.draft_sales
  WHERE park_ref = p_park_ref AND created_by = auth.uid();
END;
$$;

-- ── 7. Thermal receipt by slug ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_thermal_receipt(p_receipt_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv record;
  v_lines jsonb;
  v_sig text;
BEGIN
  SELECT
    i.id,
    i.receipt_slug,
    i.receipt_verification_sig,
    i.invoice_number,
    i.invoice_date,
    i.total_amount,
    i.total_paid,
    i.currency,
    i.payment_status,
    c.name AS customer_name
  INTO v_inv
  FROM public.invoices i
  JOIN public.customers c ON c.id = i.customer_id
  WHERE i.receipt_slug = trim(p_receipt_slug)
    AND i.deleted_at IS NULL
    AND i.migration_archived_at IS NULL;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Receipt not found');
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(l)::jsonb ORDER BY l.created_at), '[]'::jsonb)
  INTO v_lines
  FROM (
    SELECT
      li.quantity,
      li.unit_price,
      li.line_total,
      li.line_discount_percent,
      p.brand_name
    FROM public.invoice_line_items li
    LEFT JOIN public.products p ON p.id = li.sku_id
    WHERE li.invoice_id = v_inv.id
  ) l;

  v_sig := coalesce(
    v_inv.receipt_verification_sig,
    public.compute_receipt_verification_sig(v_inv.id, v_inv.total_amount)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'invoice_id', v_inv.id,
    'receipt_slug', v_inv.receipt_slug,
    'invoice_number', v_inv.invoice_number,
    'invoice_date', v_inv.invoice_date,
    'customer_name', v_inv.customer_name,
    'total_amount', v_inv.total_amount,
    'total_paid', v_inv.total_paid,
    'currency', v_inv.currency,
    'payment_status', v_inv.payment_status,
    'lines', v_lines,
    'verification_sig', v_sig,
    'qr_payload', 'HIFE-RCPT|' || v_inv.receipt_slug || '|' || v_sig || '|' || trim(to_char(v_inv.total_amount, 'FM999999990.00'))
  );
END;
$$;

-- ── 8. Quick POS: enforce rate lock + receipt slug ─────────────────────────────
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

  v_locked := coalesce(
    nullif(p_locked_rate, 0),
    (v_guard->>'locked_rate')::numeric
  );
  IF v_locked IS NULL OR v_locked <= 0 THEN
    RAISE EXCEPTION 'Locked exchange rate required for POS';
  END IF;

  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Cart is empty';
  END IF;

  v_collector := coalesce(p_collected_by, auth.uid());
  v_inv_num := coalesce(
    nullif(trim(p_invoice_number), ''),
    'QS-' || to_char(now(), 'YYYYMMDD-HH24MISS')
  );
  v_receipt_slug := public.generate_public_ref('rc');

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
    p_customer_id,
    v_inv_num,
    CURRENT_DATE,
    CURRENT_DATE + 30,
    v_total,
    CASE WHEN v_mode = 'cash' THEN v_total ELSE v_paid END,
    CASE
      WHEN v_mode = 'cash' THEN 'paid'
      WHEN v_paid > 0 THEN 'partial'
      ELSE 'due'
    END,
    coalesce(nullif(trim(p_currency), ''), 'USD'),
    'manual',
    v_collector,
    CASE v_mode WHEN 'cash' THEN 'cash'::public.invoice_payment_terms
         WHEN 'partial' THEN 'partial'::public.invoice_payment_terms
         ELSE 'credit'::public.invoice_payment_terms END,
    v_receipt_slug,
    v_locked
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
      v_inv_id,
      (v_line->>'sku_id')::uuid,
      coalesce((v_line->>'quantity')::numeric, 1),
      coalesce(v_line->>'sell_uom_code', 'LSU'),
      coalesce((v_line->>'unit_price')::numeric, 0),
      v_discount_pct,
      0, 0,
      v_gross,
      'sale'
    );
  END LOOP;

  PERFORM public.allocate_whole_invoice_inventory_fefo(v_inv_id);

  IF v_paid > 0 THEN
    INSERT INTO public.invoice_payments (
      payment_date, collected_by, collector_name,
      total_amount_usd, total_amount_ssp, status
    ) VALUES (
      CURRENT_DATE,
      v_collector,
      (SELECT full_name FROM public.profiles WHERE id = v_collector),
      CASE WHEN coalesce(nullif(trim(p_currency), ''), 'USD') = 'USD' THEN v_paid ELSE 0 END,
      CASE WHEN coalesce(nullif(trim(p_currency), ''), 'USD') = 'SSP' THEN v_paid ELSE 0 END,
      'confirmed'
    )
    RETURNING id INTO v_payment_id;

    INSERT INTO public.invoice_payment_lines (payment_id, invoice_id, amount_applied, currency)
    VALUES (
      v_payment_id,
      v_inv_id,
      v_paid,
      coalesce(nullif(trim(p_currency), ''), 'USD')
    );

    IF v_collector IS NOT NULL AND v_paid > 0 THEN
      IF coalesce(nullif(trim(p_currency), ''), 'USD') = 'USD' THEN
        INSERT INTO public.custody_balances (profile_id, currency, balance)
        VALUES (v_collector, 'USD', v_paid)
        ON CONFLICT (profile_id, currency)
        DO UPDATE SET
          balance = public.custody_balances.balance + EXCLUDED.balance,
          last_updated = now();
      ELSE
        INSERT INTO public.custody_balances (profile_id, currency, balance)
        VALUES (v_collector, 'SSP', v_paid)
        ON CONFLICT (profile_id, currency)
        DO UPDATE SET
          balance = public.custody_balances.balance + EXCLUDED.balance,
          last_updated = now();
      END IF;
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
    'verification_sig', v_sig
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_pos_currency_guard() TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_pos_daily_rate(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_security_override(text, text, uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.soft_delete_invoice_with_override(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.park_draft_sale(uuid, jsonb, text, text, numeric, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_parked_draft_sales() TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_parked_draft(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_thermal_receipt(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_receipt_verification_sig(uuid, numeric) TO authenticated;
