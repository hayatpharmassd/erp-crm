-- POS Cashier Gatekeeper: register sessions, gate orders, relief/handover, ledger isolation.

-- ── Types ──────────────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.pos_register_status AS ENUM ('closed', 'open', 'relief_active');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.pos_gate_order_status AS ENUM (
    'awaiting_payment',
    'paid_released',
    'bank_transfer_due'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.pos_settlement_type AS ENUM ('cash', 'bank_transfer');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.pos_relief_type AS ENUM ('agent_relief', 'manager_led');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.pos_relief_status AS ENUM ('active', 'pending_handover', 'merged');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── Agent PIN (bcrypt via pgcrypto) ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_agent_pins (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.pos_agent_pins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pos_agent_pins_own" ON public.pos_agent_pins
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

-- ── Daily register (zero-start) ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_register_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_date date NOT NULL DEFAULT CURRENT_DATE,
  cashier_id uuid NOT NULL REFERENCES public.profiles (id),
  status public.pos_register_status NOT NULL DEFAULT 'closed',
  opening_float_usd numeric NOT NULL DEFAULT 0,
  opening_float_ssp numeric NOT NULL DEFAULT 0,
  gross_sales_usd numeric NOT NULL DEFAULT 0,
  gross_sales_ssp numeric NOT NULL DEFAULT 0,
  net_cash_usd numeric NOT NULL DEFAULT 0,
  net_cash_ssp numeric NOT NULL DEFAULT 0,
  bank_transfer_due_usd numeric NOT NULL DEFAULT 0,
  bank_transfer_due_ssp numeric NOT NULL DEFAULT 0,
  opened_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_date, cashier_id)
);

CREATE INDEX IF NOT EXISTS pos_register_sessions_date_idx
  ON public.pos_register_sessions (business_date DESC, cashier_id);

ALTER TABLE public.pos_register_sessions ENABLE ROW LEVEL SECURITY;

-- ── Gate orders (agent → cashier queue) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_gate_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_ref text NOT NULL UNIQUE,
  register_session_id uuid REFERENCES public.pos_register_sessions (id),
  invoice_id uuid NOT NULL REFERENCES public.invoices (id),
  agent_profile_id uuid NOT NULL REFERENCES public.profiles (id),
  customer_id uuid NOT NULL REFERENCES public.customers (id),
  status public.pos_gate_order_status NOT NULL DEFAULT 'awaiting_payment',
  settlement_type public.pos_settlement_type NOT NULL DEFAULT 'cash',
  currency text NOT NULL DEFAULT 'USD',
  total_amount numeric NOT NULL,
  print_manifest boolean NOT NULL DEFAULT false,
  print_delivery_note boolean NOT NULL DEFAULT false,
  print_released_at timestamptz,
  paid_at timestamptz,
  paid_by_cashier_id uuid REFERENCES public.profiles (id),
  locked_rate numeric,
  is_new_pulse boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pos_gate_orders_status_idx
  ON public.pos_gate_orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS pos_gate_orders_register_idx
  ON public.pos_gate_orders (register_session_id, created_at DESC);

ALTER TABLE public.pos_gate_orders ENABLE ROW LEVEL SECURITY;

-- ── Relief / handover sub-sessions ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_relief_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  register_session_id uuid NOT NULL REFERENCES public.pos_register_sessions (id),
  relief_type public.pos_relief_type NOT NULL,
  status public.pos_relief_status NOT NULL DEFAULT 'active',
  agent_profile_id uuid REFERENCES public.profiles (id),
  manager_profile_id uuid REFERENCES public.profiles (id),
  cash_usd numeric NOT NULL DEFAULT 0,
  cash_ssp numeric NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  handover_accepted_at timestamptz,
  notes text
);

ALTER TABLE public.pos_relief_sessions ENABLE ROW LEVEL SECURITY;

-- ── Helpers ──────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._pos_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT app_role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public._pos_is_cashier()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public._pos_role() = 'cashier'::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public._pos_is_manager()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public._pos_role() IN ('wholesale_manager', 'admin', 'ceo', 'operations_manager');
$$;

CREATE OR REPLACE FUNCTION public._pos_active_register_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id
  FROM public.pos_register_sessions
  WHERE cashier_id = auth.uid()
    AND business_date = CURRENT_DATE
    AND status IN ('open', 'relief_active')
  LIMIT 1;
  RETURN v_id;
END;
$$;

-- ── Set / verify agent PIN ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_pos_agent_pin(p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF length(trim(coalesce(p_pin, ''))) < 4 THEN
    RAISE EXCEPTION 'PIN must be at least 4 digits';
  END IF;
  INSERT INTO public.pos_agent_pins (profile_id, pin_hash, updated_at)
  VALUES (auth.uid(), extensions.crypt(trim(p_pin), extensions.gen_salt('bf')), now())
  ON CONFLICT (profile_id)
  DO UPDATE SET pin_hash = EXCLUDED.pin_hash, updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_pos_agent_pin(p_agent_id uuid, p_pin text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
BEGIN
  SELECT pin_hash INTO v_hash FROM public.pos_agent_pins WHERE profile_id = p_agent_id;
  IF v_hash IS NULL THEN RETURN false; END IF;
  RETURN extensions.crypt(trim(p_pin), v_hash) = v_hash;
END;
$$;

-- ── Open register (zero-start) ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.open_pos_register(
  p_opening_usd numeric DEFAULT 0,
  p_opening_ssp numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public._pos_is_cashier() AND public._pos_role() NOT IN ('admin', 'ceo') THEN
    RAISE EXCEPTION 'Only cashiers can open the register';
  END IF;
  IF coalesce(p_opening_usd, 0) <> 0 OR coalesce(p_opening_ssp, 0) <> 0 THEN
    RAISE EXCEPTION 'Zero-start protocol: opening float must be $0';
  END IF;

  INSERT INTO public.pos_register_sessions (
    business_date, cashier_id, status, opening_float_usd, opening_float_ssp, opened_at
  ) VALUES (
    CURRENT_DATE, auth.uid(), 'open', 0, 0, now()
  )
  ON CONFLICT (business_date, cashier_id)
  DO UPDATE SET
    status = 'open',
    opened_at = coalesce(public.pos_register_sessions.opened_at, now()),
    closed_at = NULL
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('register_session_id', v_id, 'status', 'open');
END;
$$;

-- ── Create gate order (agent; no cash until cashier confirms) ─────────────────
CREATE OR REPLACE FUNCTION public.create_pos_gate_order(
  p_customer_id uuid,
  p_lines jsonb,
  p_settlement_type text DEFAULT 'cash',
  p_currency text DEFAULT 'USD',
  p_print_manifest boolean DEFAULT false,
  p_print_delivery_note boolean DEFAULT false,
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
  v_locked numeric;
  v_inv_id uuid;
  v_inv_num text;
  v_order_ref text;
  v_receipt_slug text;
  v_sig text;
  v_line jsonb;
  v_total numeric := 0;
  v_gross numeric;
  v_discount_pct numeric := greatest(coalesce(p_cart_discount_percent, 0), 0);
  v_settlement public.pos_settlement_type;
  v_status public.pos_gate_order_status;
  v_gate_id uuid;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN (
    'pos_attendant', 'sales_representative', 'marketing_representative',
    'store_manager', 'wholesale_manager', 'admin', 'ceo'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  v_guard := public.get_pos_currency_guard();
  IF NOT coalesce((v_guard->>'sales_allowed')::boolean, false) THEN
    RAISE EXCEPTION 'POS blocked: confirm daily exchange rate first';
  END IF;

  v_locked := coalesce(nullif(p_locked_rate, 0), (v_guard->>'locked_rate')::numeric);
  v_settlement := CASE lower(trim(p_settlement_type))
    WHEN 'bank_transfer' THEN 'bank_transfer'::public.pos_settlement_type
    ELSE 'cash'::public.pos_settlement_type
  END;
  v_status := CASE v_settlement
    WHEN 'bank_transfer' THEN 'bank_transfer_due'::public.pos_gate_order_status
    ELSE 'awaiting_payment'::public.pos_gate_order_status
  END;

  v_inv_num := 'GO-' || to_char(now(), 'YYYYMMDD-HH24MISS');
  v_order_ref := public.generate_public_ref('go');
  v_receipt_slug := public.generate_public_ref('rc');

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_gross := coalesce((v_line->>'line_total')::numeric, 0);
    IF v_discount_pct > 0 THEN
      v_gross := v_gross * (1 - v_discount_pct / 100.0);
    END IF;
    v_total := v_total + v_gross;
  END LOOP;

  IF v_total <= 0 THEN RAISE EXCEPTION 'Order total must be positive'; END IF;

  INSERT INTO public.invoices (
    customer_id, invoice_number, invoice_date, due_date,
    total_amount, total_paid, payment_status, currency,
    source, created_by, payment_terms, receipt_slug, exchange_rate_used
  ) VALUES (
    p_customer_id, v_inv_num, CURRENT_DATE, CURRENT_DATE + 30,
    v_total, 0,
    CASE WHEN v_settlement = 'bank_transfer' THEN 'due' ELSE 'due' END,
    coalesce(nullif(trim(p_currency), ''), 'USD'),
    'manual', auth.uid(),
    CASE WHEN v_settlement = 'bank_transfer' THEN 'credit'::public.invoice_payment_terms
         ELSE 'cash'::public.invoice_payment_terms END,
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
      v_inv_id,
      (v_line->>'sku_id')::uuid,
      coalesce((v_line->>'quantity')::numeric, 1),
      coalesce(v_line->>'sell_uom_code', 'LSU'),
      coalesce((v_line->>'unit_price')::numeric, 0),
      v_discount_pct, 0, 0, v_gross, 'sale'
    );
  END LOOP;

  PERFORM public.allocate_whole_invoice_inventory_fefo(v_inv_id);

  INSERT INTO public.pos_gate_orders (
    order_ref, invoice_id, agent_profile_id, customer_id,
    status, settlement_type, currency, total_amount,
    print_manifest, print_delivery_note, locked_rate
  ) VALUES (
    v_order_ref, v_inv_id, auth.uid(), p_customer_id,
    v_status, v_settlement, coalesce(nullif(trim(p_currency), ''), 'USD'),
    v_total, coalesce(p_print_manifest, false), coalesce(p_print_delivery_note, false),
    v_locked
  )
  RETURNING id INTO v_gate_id;

  RETURN jsonb_build_object(
    'gate_order_id', v_gate_id,
    'order_ref', v_order_ref,
    'invoice_id', v_inv_id,
    'invoice_number', v_inv_num,
    'receipt_slug', v_receipt_slug,
    'status', v_status::text,
    'total_amount', v_total,
    'print_manifest', coalesce(p_print_manifest, false),
    'print_delivery_note', coalesce(p_print_delivery_note, false)
  );
END;
$$;

-- ── Confirm cash (cashier gridlock → releases print) ───────────────────────────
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

  INSERT INTO public.invoice_payments (
    payment_date, collected_by, collector_name,
    total_amount_usd, total_amount_ssp, status
  ) VALUES (
    CURRENT_DATE, auth.uid(),
    (SELECT full_name FROM public.profiles WHERE id = auth.uid()),
    CASE WHEN v_ord.currency = 'USD' THEN v_paid ELSE 0 END,
    CASE WHEN v_ord.currency = 'SSP' THEN v_paid ELSE 0 END,
    'confirmed'
  )
  RETURNING id INTO v_payment_id;

  INSERT INTO public.invoice_payment_lines (payment_id, invoice_id, amount_applied, currency)
  VALUES (v_payment_id, v_inv.id, v_paid, v_ord.currency);

  UPDATE public.invoices
  SET total_paid = v_paid, payment_status = 'paid', updated_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.custody_balances (profile_id, currency, balance)
  VALUES (auth.uid(), v_ord.currency, v_paid)
  ON CONFLICT (profile_id, currency)
  DO UPDATE SET balance = public.custody_balances.balance + EXCLUDED.balance, last_updated = now();

  UPDATE public.pos_gate_orders
  SET
    status = 'paid_released',
    register_session_id = v_reg_id,
    paid_at = now(),
    paid_by_cashier_id = auth.uid(),
    print_released_at = now(),
    is_new_pulse = false
  WHERE id = v_ord.id;

  UPDATE public.pos_register_sessions
  SET
    gross_sales_usd = gross_sales_usd + CASE WHEN v_ord.currency = 'USD' THEN v_paid ELSE 0 END,
    gross_sales_ssp = gross_sales_ssp + CASE WHEN v_ord.currency = 'SSP' THEN v_paid ELSE 0 END,
    net_cash_usd = net_cash_usd + CASE WHEN v_ord.currency = 'USD' THEN v_paid ELSE 0 END,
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
    'invoice_number', v_inv.invoice_number
  );
END;
$$;

-- ── Relief: agent PIN accept ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.start_pos_agent_relief(
  p_agent_id uuid,
  p_pin text,
  p_cash_usd numeric DEFAULT 0,
  p_cash_ssp numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg_id uuid;
  v_relief_id uuid;
BEGIN
  IF NOT public._pos_is_cashier() THEN
    RAISE EXCEPTION 'Only cashier can initiate relief';
  END IF;
  v_reg_id := public._pos_active_register_id();
  IF v_reg_id IS NULL THEN RAISE EXCEPTION 'Open register first'; END IF;

  IF NOT public.verify_pos_agent_pin(p_agent_id, p_pin) THEN
    RAISE EXCEPTION 'Invalid agent PIN';
  END IF;

  UPDATE public.pos_register_sessions SET status = 'relief_active' WHERE id = v_reg_id;

  INSERT INTO public.pos_relief_sessions (
    register_session_id, relief_type, agent_profile_id, cash_usd, cash_ssp
  ) VALUES (
    v_reg_id, 'agent_relief', p_agent_id, coalesce(p_cash_usd, 0), coalesce(p_cash_ssp, 0)
  )
  RETURNING id INTO v_relief_id;

  RETURN jsonb_build_object('relief_session_id', v_relief_id, 'relief_type', 'agent_relief');
END;
$$;

CREATE OR REPLACE FUNCTION public.start_pos_manager_relief(
  p_cash_usd numeric DEFAULT 0,
  p_cash_ssp numeric DEFAULT 0,
  p_notes text DEFAULT NULL,
  p_register_session_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg_id uuid;
  v_relief_id uuid;
BEGIN
  IF NOT public._pos_is_manager() THEN
    RAISE EXCEPTION 'Wholesale manager or admin required for manager-led cash session';
  END IF;

  v_reg_id := coalesce(
    p_register_session_id,
    public._pos_active_register_id(),
    (SELECT id FROM public.pos_register_sessions
     WHERE business_date = CURRENT_DATE AND status IN ('open', 'relief_active')
     ORDER BY opened_at DESC NULLS LAST LIMIT 1)
  );
  IF v_reg_id IS NULL THEN RAISE EXCEPTION 'No open register session today'; END IF;

  UPDATE public.pos_register_sessions SET status = 'relief_active' WHERE id = v_reg_id;

  INSERT INTO public.pos_relief_sessions (
    register_session_id, relief_type, manager_profile_id, cash_usd, cash_ssp, notes
  ) VALUES (
    v_reg_id, 'manager_led', auth.uid(), coalesce(p_cash_usd, 0), coalesce(p_cash_ssp, 0), p_notes
  )
  RETURNING id INTO v_relief_id;

  RETURN jsonb_build_object('relief_session_id', v_relief_id, 'relief_type', 'manager_led');
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_pos_handover(p_relief_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_relief public.pos_relief_sessions%ROWTYPE;
BEGIN
  IF NOT public._pos_is_cashier() THEN
    RAISE EXCEPTION 'Only cashier can accept handover';
  END IF;

  SELECT * INTO v_relief
  FROM public.pos_relief_sessions
  WHERE id = p_relief_session_id
    AND status = 'active'
    AND register_session_id = public._pos_active_register_id();

  IF NOT FOUND THEN RAISE EXCEPTION 'Active relief session not found'; END IF;

  UPDATE public.pos_relief_sessions
  SET status = 'merged', handover_accepted_at = now()
  WHERE id = v_relief.id;

  UPDATE public.pos_register_sessions
  SET
    status = 'open',
    net_cash_usd = net_cash_usd + v_relief.cash_usd,
    net_cash_ssp = net_cash_ssp + v_relief.cash_ssp
  WHERE id = v_relief.register_session_id;

  RETURN jsonb_build_object('ok', true, 'merged_usd', v_relief.cash_usd, 'merged_ssp', v_relief.cash_ssp);
END;
$$;

-- ── Dashboard payloads ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_pos_agent_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_guard jsonb;
  v_pending int;
  v_orders jsonb;
BEGIN
  v_guard := public.get_pos_currency_guard();

  SELECT count(*)::int INTO v_pending
  FROM public.pos_gate_orders
  WHERE agent_profile_id = auth.uid()
    AND status = 'awaiting_payment'
    AND created_at::date = CURRENT_DATE;

  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT o.order_ref, o.status, o.total_amount, o.currency, o.created_at,
           c.name AS customer_name, i.invoice_number
    FROM public.pos_gate_orders o
    JOIN public.customers c ON c.id = o.customer_id
    JOIN public.invoices i ON i.id = o.invoice_id
    WHERE o.agent_profile_id = auth.uid()
      AND o.created_at::date = CURRENT_DATE
      AND o.status IN ('awaiting_payment', 'bank_transfer_due')
    ORDER BY o.created_at DESC
    LIMIT 30
  ) x;

  RETURN jsonb_build_object(
    'currency_guard', v_guard,
    'pending_payments_count', v_pending,
    'pending_orders', v_orders
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pos_cashier_command()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg public.pos_register_sessions%ROWTYPE;
  v_queue jsonb;
  v_ledger jsonb;
  v_relief jsonb;
BEGIN
  IF NOT public._pos_is_cashier() AND public._pos_role() NOT IN ('admin', 'ceo') THEN
    RAISE EXCEPTION 'Cashier access only';
  END IF;

  SELECT * INTO v_reg
  FROM public.pos_register_sessions
  WHERE cashier_id = auth.uid() AND business_date = CURRENT_DATE;

  SELECT coalesce(jsonb_agg(row_to_json(q)::jsonb ORDER BY q.created_at ASC), '[]'::jsonb)
  INTO v_queue
  FROM (
    SELECT o.id, o.order_ref, o.total_amount, o.currency, o.is_new_pulse,
           o.settlement_type, o.created_at,
           c.name AS customer_name, p.full_name AS agent_name, i.invoice_number
    FROM public.pos_gate_orders o
    JOIN public.customers c ON c.id = o.customer_id
    JOIN public.profiles p ON p.id = o.agent_profile_id
    JOIN public.invoices i ON i.id = o.invoice_id
    WHERE o.status = 'awaiting_payment'
      AND o.settlement_type = 'cash'
      AND o.created_at::date = CURRENT_DATE
    ORDER BY o.created_at ASC
  ) q;

  IF v_reg.id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) INTO v_ledger
    FROM (
      SELECT o.order_ref, o.status::text AS status, o.total_amount, o.currency,
             o.paid_at, c.name AS customer_name, i.invoice_number
      FROM public.pos_gate_orders o
      JOIN public.customers c ON c.id = o.customer_id
      JOIN public.invoices i ON i.id = o.invoice_id
      WHERE o.register_session_id = v_reg.id
      ORDER BY coalesce(o.paid_at, o.created_at) DESC
    ) r;
  ELSE
    v_ledger := '[]'::jsonb;
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(rs)::jsonb), '[]'::jsonb) INTO v_relief
  FROM (
    SELECT rs.id, rs.relief_type::text, rs.status::text, rs.cash_usd, rs.cash_ssp,
           rs.started_at, a.full_name AS agent_name
    FROM public.pos_relief_sessions rs
    LEFT JOIN public.profiles a ON a.id = rs.agent_profile_id
    WHERE rs.register_session_id = v_reg.id AND rs.status = 'active'
  ) rs;

  RETURN jsonb_build_object(
    'register', CASE WHEN v_reg.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_reg.id,
      'status', v_reg.status::text,
      'opened_at', v_reg.opened_at,
      'gross_sales_usd', v_reg.gross_sales_usd,
      'gross_sales_ssp', v_reg.gross_sales_ssp,
      'net_cash_usd', v_reg.net_cash_usd,
      'net_cash_ssp', v_reg.net_cash_ssp,
      'bank_transfer_due_usd', (
        SELECT coalesce(sum(total_amount), 0) FROM public.pos_gate_orders
        WHERE status = 'bank_transfer_due' AND currency = 'USD' AND created_at::date = CURRENT_DATE
      ),
      'bank_transfer_due_ssp', (
        SELECT coalesce(sum(total_amount), 0) FROM public.pos_gate_orders
        WHERE status = 'bank_transfer_due' AND currency = 'SSP' AND created_at::date = CURRENT_DATE
      )
    ) END,
    'awaiting_queue', v_queue,
    'today_ledger', v_ledger,
    'active_relief', v_relief,
    'business_date', CURRENT_DATE
  );
END;
$$;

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
BEGIN
  IF NOT public._pos_is_manager() THEN
    RAISE EXCEPTION 'Manager access only';
  END IF;

  v_guard := public.get_pos_currency_guard();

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
    'archived_registers', v_history
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_pos_order_pulse(p_order_ref text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.pos_gate_orders SET is_new_pulse = false
  WHERE order_ref = trim(p_order_ref);
END;
$$;

-- RLS: cashiers see today only; managers see all
CREATE POLICY "pos_register_cashier_today" ON public.pos_register_sessions
  FOR SELECT TO authenticated
  USING (
    public._pos_is_manager()
    OR (cashier_id = auth.uid() AND business_date = CURRENT_DATE)
  );

CREATE POLICY "pos_register_cashier_write" ON public.pos_register_sessions
  FOR ALL TO authenticated
  USING (cashier_id = auth.uid() AND business_date = CURRENT_DATE)
  WITH CHECK (cashier_id = auth.uid());

CREATE POLICY "pos_gate_orders_read" ON public.pos_gate_orders
  FOR SELECT TO authenticated
  USING (
    public._pos_is_manager()
    OR agent_profile_id = auth.uid()
    OR public._pos_is_cashier()
    OR public._pos_role() IN ('admin', 'ceo')
  );

CREATE POLICY "pos_relief_read" ON public.pos_relief_sessions
  FOR SELECT TO authenticated
  USING (public._pos_is_manager() OR public._pos_is_cashier());

GRANT EXECUTE ON FUNCTION public.set_pos_agent_pin(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_pos_register(numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_pos_gate_order(uuid, jsonb, text, text, boolean, boolean, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_pos_cash_received(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_pos_agent_relief(uuid, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_pos_manager_relief(numeric, numeric, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_pos_handover(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_agent_dashboard() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_cashier_command() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_manager_god_view(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_pos_order_pulse(text) TO authenticated;
