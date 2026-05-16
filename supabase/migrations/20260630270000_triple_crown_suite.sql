-- Triple Crown Suite: B2B Portal, Predictive Procurement, Fleet War Room, SMS nudges.

-- ── 1. Customer portal role + loyalty (enum value in 20260630269999) ──────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers (id);

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS loyalty_level text NOT NULL DEFAULT 'Standard',
  ADD COLUMN IF NOT EXISTS med_points_balance numeric(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS portal_tracking_slug text;

CREATE UNIQUE INDEX IF NOT EXISTS customers_portal_tracking_slug_uidx
  ON public.customers (portal_tracking_slug)
  WHERE portal_tracking_slug IS NOT NULL;

COMMENT ON COLUMN public.customers.loyalty_level IS 'B2B loyalty tier shown on customer portal.';
COMMENT ON COLUMN public.customers.med_points_balance IS 'Redeemable Med-Points balance.';
COMMENT ON COLUMN public.customers.portal_tracking_slug IS 'Public slug for delivery tracking deep-links.';

-- ── 2. B2B requisitions ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.b2b_requisitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_number text NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES public.customers (id),
  submitted_by uuid NOT NULL REFERENCES public.profiles (id),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'queued_cashier', 'fulfilled', 'cancelled')),
  lines jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_amount numeric(18, 4) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'USD',
  gate_order_id uuid REFERENCES public.pos_gate_orders (id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS b2b_requisitions_customer_idx
  ON public.b2b_requisitions (customer_id, created_at DESC);

ALTER TABLE public.b2b_requisitions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "b2b_requisitions_portal" ON public.b2b_requisitions
  FOR ALL TO authenticated
  USING (
    public.get_app_role() = 'customer_portal'
    AND customer_id = (SELECT customer_id FROM public.profiles WHERE id = auth.uid())
  )
  WITH CHECK (
    public.get_app_role() = 'customer_portal'
    AND customer_id = (SELECT customer_id FROM public.profiles WHERE id = auth.uid())
  );

CREATE POLICY "b2b_requisitions_staff_read" ON public.b2b_requisitions
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'cashier', 'wholesale_manager', 'admin', 'ceo', 'operations_manager', 'store_manager'
  ));

ALTER TABLE public.pos_gate_orders
  ADD COLUMN IF NOT EXISTS order_source text NOT NULL DEFAULT 'agent';

-- ── 3. Purchase orders (draft PO from predictive engine) ─────────────────────
CREATE TABLE IF NOT EXISTS public.purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'received', 'cancelled')),
  supplier_name text,
  notes text,
  total_estimated_usd numeric(18, 4) NOT NULL DEFAULT 0,
  cover_days int NOT NULL DEFAULT 60,
  created_by uuid REFERENCES public.profiles (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES public.purchase_orders (id) ON DELETE CASCADE,
  sku_id uuid NOT NULL REFERENCES public.products (id),
  quantity_lsu numeric(18, 4) NOT NULL,
  estimated_unit_cost numeric(18, 4) NOT NULL DEFAULT 0,
  line_total numeric(18, 4) NOT NULL DEFAULT 0,
  rationale text
);

ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY "purchase_orders_finance" ON public.purchase_orders
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager', 'store_manager', 'accountant', 'admin', 'ceo', 'operations_manager'
  ))
  WITH CHECK (public.get_app_role() IN (
    'wholesale_manager', 'store_manager', 'accountant', 'admin', 'ceo', 'operations_manager'
  ));

CREATE POLICY "purchase_order_lines_finance" ON public.purchase_order_lines
  FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

-- ── 4. SMS outbound queue ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.outbound_sms_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid REFERENCES public.dispatch_manifests (id),
  customer_id uuid REFERENCES public.customers (id),
  phone_number text NOT NULL,
  message_body text NOT NULL,
  tracking_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  provider_response text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX IF NOT EXISTS outbound_sms_queue_pending_idx
  ON public.outbound_sms_queue (status, created_at)
  WHERE status = 'pending';

ALTER TABLE public.outbound_sms_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "outbound_sms_staff" ON public.outbound_sms_queue
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo', 'operations_manager', 'wholesale_manager'));

ALTER TABLE public.dispatch_manifests
  ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;

-- ── 5. Customer portal dashboard ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._portal_customer_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT customer_id FROM public.profiles
  WHERE id = auth.uid() AND app_role = 'customer_portal';
$$;

CREATE OR REPLACE FUNCTION public.get_customer_portal_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid uuid;
  v_cust public.customers%ROWTYPE;
  v_outstanding numeric;
  v_pending int;
BEGIN
  v_cid := public._portal_customer_id();
  IF v_cid IS NULL THEN
    RAISE EXCEPTION 'Customer portal access only';
  END IF;

  SELECT * INTO v_cust FROM public.customers WHERE id = v_cid;

  SELECT coalesce(sum(balance_due), 0) INTO v_outstanding
  FROM public.v_invoice_aging
  WHERE customer_id = v_cid AND payment_status NOT IN ('paid', 'written_off');

  SELECT count(*)::int INTO v_pending
  FROM public.b2b_requisitions
  WHERE customer_id = v_cid AND status IN ('pending', 'queued_cashier');

  RETURN jsonb_build_object(
    'customer_id', v_cid,
    'customer_name', v_cust.name,
    'loyalty_level', v_cust.loyalty_level,
    'med_points', v_cust.med_points_balance,
    'outstanding_balance', v_outstanding,
    'pending_requisitions', v_pending,
    'tracking_slug', v_cust.portal_tracking_slug
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_customer_portal_catalog()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid uuid;
BEGIN
  v_cid := public._portal_customer_id();
  IF v_cid IS NULL THEN RAISE EXCEPTION 'Customer portal access only'; END IF;

  RETURN (
    SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.brand_name), '[]'::jsonb)
    FROM (
      SELECT
        p.id AS sku_id,
        p.brand_name,
        coalesce(p.min_wholesale_price, p.target_retail_price, 0) AS unit_price,
        coalesce(sum(b.units_on_hand_lsu), 0) AS available_lsu
      FROM public.products p
      LEFT JOIN public.stock_batches b ON b.sku_id = p.id
        AND coalesce(b.status, 'available') = 'available'
        AND b.units_on_hand_lsu > 0
      WHERE p.deleted_at IS NULL
      GROUP BY p.id, p.brand_name, p.min_wholesale_price, p.target_retail_price
      HAVING coalesce(sum(b.units_on_hand_lsu), 0) > 0
      ORDER BY p.brand_name
      LIMIT 200
    ) x
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_b2b_requisition(p_lines jsonb, p_notes text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid uuid;
  v_req_id uuid;
  v_req_num text;
  v_line jsonb;
  v_total numeric := 0;
  v_gate jsonb;
  v_order_ref text;
BEGIN
  v_cid := public._portal_customer_id();
  IF v_cid IS NULL THEN RAISE EXCEPTION 'Customer portal access only'; END IF;
  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Add at least one line';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_total := v_total + coalesce((v_line->>'line_total')::numeric, 0);
  END LOOP;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Requisition total must be positive'; END IF;

  v_req_num := 'BR-' || to_char(now(), 'YYYYMMDD-HH24MISS');

  INSERT INTO public.b2b_requisitions (
    requisition_number, customer_id, submitted_by, status, lines, total_amount, notes
  ) VALUES (
    v_req_num, v_cid, auth.uid(), 'pending', p_lines, v_total, p_notes
  )
  RETURNING id INTO v_req_id;

  -- Queue to cashier via gate order (portal user as submitting agent)
  SELECT public.create_pos_gate_order(
    v_cid, p_lines, 'cash', 'USD', false, false, NULL, 0
  ) INTO v_gate;

  v_order_ref := v_gate->>'order_ref';

  UPDATE public.pos_gate_orders
  SET order_source = 'b2b_portal'
  WHERE order_ref = v_order_ref;

  UPDATE public.b2b_requisitions
  SET
    status = 'queued_cashier',
    gate_order_id = (v_gate->>'gate_order_id')::uuid,
    updated_at = now()
  WHERE id = v_req_id;

  RETURN jsonb_build_object(
    'requisition_id', v_req_id,
    'requisition_number', v_req_num,
    'order_ref', v_order_ref,
    'status', 'queued_cashier',
    'total_amount', v_total
  );
END;
$$;

-- Allow customer_portal to call gate order creation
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
    'store_manager', 'wholesale_manager', 'admin', 'ceo', 'customer_portal'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  IF v_role = 'customer_portal' THEN
    IF p_customer_id IS DISTINCT FROM (SELECT customer_id FROM public.profiles WHERE id = auth.uid()) THEN
      RAISE EXCEPTION 'Cannot submit orders for another customer';
    END IF;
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
    v_total, 0, 'due',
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
    print_manifest, print_delivery_note, locked_rate, order_source
  ) VALUES (
    v_order_ref, v_inv_id, auth.uid(), p_customer_id,
    v_status, v_settlement, coalesce(nullif(trim(p_currency), ''), 'USD'),
    v_total, coalesce(p_print_manifest, false), coalesce(p_print_delivery_note, false),
    v_locked,
    CASE WHEN v_role = 'customer_portal' THEN 'b2b_portal' ELSE 'agent' END
  )
  RETURNING id INTO v_gate_id;

  RETURN jsonb_build_object(
    'gate_order_id', v_gate_id,
    'order_ref', v_order_ref,
    'invoice_id', v_inv_id,
    'invoice_number', v_inv_num,
    'receipt_slug', v_receipt_slug,
    'status', v_status::text,
    'total_amount', v_total
  );
END;
$$;

-- ── 6. Predictive restock plan ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_predictive_restock_plan()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
  v_forex jsonb;
BEGIN
  PERFORM public.refresh_inventory_velocity_engine();
  v_forex := public.get_ai_price_recommendations(100);

  SELECT coalesce(jsonb_agg(row_to_json(r)::jsonb ORDER BY
    CASE WHEN r.priority = 'critical_restock' THEN 1 ELSE 2 END,
    r.days_until_stockout ASC NULLS LAST
  ), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      p.id AS sku_id,
      p.brand_name,
      coalesce(v.units_per_day, 0) AS daily_velocity,
      coalesce(oh.on_hand_lsu, 0) AS current_stock_lsu,
      coalesce(rl.lead_time_days, 7) AS lead_time_days,
      coalesce(rl.lead_time_days, 7) * coalesce(v.units_per_day, 0) AS demand_during_lead_time,
      coalesce(lc.landed_cost, 0) AS landed_cost,
      CASE
        WHEN coalesce(v.units_per_day, 0) > 0
          AND coalesce(rl.lead_time_days, 7) * v.units_per_day > coalesce(oh.on_hand_lsu, 0)
        THEN 'critical_restock'
        WHEN coalesce(v.units_per_day, 0) < 0.15 AND coalesce(oh.on_hand_lsu, 0) > 0
        THEN 'slow_mover'
        ELSE 'watch'
      END AS priority,
      CASE
        WHEN coalesce(v.units_per_day, 0) > 0
          THEN round(coalesce(oh.on_hand_lsu, 0) / v.units_per_day, 1)
        ELSE 9999
      END AS days_until_stockout,
      greatest(
        round(coalesce(v.units_per_day, 0) * 60 - coalesce(oh.on_hand_lsu, 0), 0),
        0
      ) AS suggested_lsu_60d,
      (
        SELECT r->>'recommendation_type'
        FROM jsonb_array_elements(v_forex->'recommendations') r
        WHERE (r->>'sku_id')::uuid = p.id
        LIMIT 1
      ) AS ai_signal
    FROM public.products p
    LEFT JOIN (
      SELECT li.sku_id, sum(li.quantity) / 30.0 AS units_per_day
      FROM public.invoice_line_items li
      JOIN public.invoices inv ON inv.id = li.invoice_id AND inv.deleted_at IS NULL
      WHERE inv.invoice_date >= CURRENT_DATE - 30
      GROUP BY li.sku_id
    ) v ON v.sku_id = p.id
    LEFT JOIN (
      SELECT b.sku_id,
        sum(b.units_on_hand_lsu) AS on_hand_lsu,
        CASE WHEN sum(b.units_on_hand_lsu) > 0 THEN
          sum(b.units_on_hand_lsu * coalesce(nullif(b.landed_cost_unit, 0), 0)) / sum(b.units_on_hand_lsu)
        ELSE 0 END AS landed_cost
      FROM public.stock_batches b
      WHERE coalesce(b.status, 'available') = 'available' AND b.units_on_hand_lsu > 0
      GROUP BY b.sku_id
    ) oh ON oh.sku_id = p.id
    LEFT JOIN public.sku_reorder_levels rl ON rl.sku_id = p.id
    LEFT JOIN LATERAL (
      SELECT coalesce(nullif(b.landed_cost_unit, 0), 0) AS landed_cost
      FROM public.stock_batches b
      WHERE b.sku_id = p.id AND coalesce(b.status, 'available') = 'available'
      ORDER BY b.expiry_date ASC NULLS LAST
      LIMIT 1
    ) lc ON true
    WHERE p.deleted_at IS NULL
      AND (
        (coalesce(v.units_per_day, 0) > 0 AND coalesce(rl.lead_time_days, 7) * v.units_per_day > coalesce(oh.on_hand_lsu, 0))
        OR coalesce(oh.on_hand_lsu, 0) <= coalesce(rl.min_qty_lsu, 0)
      )
  ) r;

  RETURN jsonb_build_object(
    'forex_context', v_forex->'forex_slide_pct',
    'lines', v_rows,
    'generated_at', now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_draft_purchase_order_from_restock(
  p_sku_ids uuid[] DEFAULT NULL,
  p_cover_days int DEFAULT 60,
  p_supplier_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_plan jsonb;
  v_po_id uuid;
  v_po_num text;
  v_total numeric := 0;
  v_item jsonb;
  v_sku uuid;
  v_qty numeric;
  v_cost numeric;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager', 'store_manager', 'accountant', 'admin', 'ceo', 'operations_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  v_plan := public.get_predictive_restock_plan();
  v_po_num := 'PO-' || to_char(now(), 'YYYYMMDD-HH24MISS');

  INSERT INTO public.purchase_orders (
    po_number, status, supplier_name, cover_days, created_by, notes
  ) VALUES (
    v_po_num, 'draft', coalesce(p_supplier_name, 'TBD Supplier'),
    greatest(coalesce(p_cover_days, 60), 1), auth.uid(),
    'Auto-generated from predictive restock engine'
  )
  RETURNING id INTO v_po_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_plan->'lines')
  LOOP
    IF p_sku_ids IS NOT NULL AND NOT ((v_item->>'sku_id')::uuid = ANY(p_sku_ids)) THEN
      CONTINUE;
    END IF;
    v_sku := (v_item->>'sku_id')::uuid;
    v_qty := greatest((v_item->>'suggested_lsu_60d')::numeric, 0);
    v_cost := coalesce((v_item->>'landed_cost')::numeric, 0);
    IF v_qty <= 0 THEN CONTINUE; END IF;

    INSERT INTO public.purchase_order_lines (
      purchase_order_id, sku_id, quantity_lsu, estimated_unit_cost, line_total, rationale
    ) VALUES (
      v_po_id, v_sku, v_qty, v_cost, round(v_qty * v_cost, 4),
      format('Priority: %s · 60d cover', v_item->>'priority')
    );
    v_total := v_total + round(v_qty * v_cost, 4);
  END LOOP;

  UPDATE public.purchase_orders SET total_estimated_usd = v_total WHERE id = v_po_id;

  RETURN jsonb_build_object(
    'purchase_order_id', v_po_id,
    'po_number', v_po_num,
    'total_estimated_usd', v_total,
    'line_count', (SELECT count(*) FROM public.purchase_order_lines WHERE purchase_order_id = v_po_id)
  );
END;
$$;

-- ── 7. Fleet war room snapshot ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_fleet_war_room_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_manifests jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(row_to_json(m)::jsonb), '[]'::jsonb)
  INTO v_manifests
  FROM (
    SELECT
      dm.id AS manifest_id,
      dm.manifest_number,
      dm.status::text AS status,
      fv.label AS vehicle_label,
      fv.is_refrigerated,
      pr.full_name AS driver_name,
      (
        SELECT coalesce(sum(sd.total_amount), 0)
        FROM public.manifest_stops ms
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        WHERE ms.manifest_id = dm.id
      ) AS goods_value_usd,
      EXISTS (
        SELECT 1
        FROM public.manifest_stops ms
        WHERE ms.manifest_id = dm.id
          AND public.sales_document_requires_cold_chain(ms.sales_document_id)
          AND (
            ms.status = 'pending'
            OR ms.delivery_temp_celsius IS NULL
            OR ms.delivery_temp_celsius < 2
            OR ms.delivery_temp_celsius > 8
          )
      ) AS cold_chain_alert,
      (
        SELECT c.latitude FROM public.manifest_stops ms
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        JOIN public.customers c ON c.id = sd.customer_id
        WHERE ms.manifest_id = dm.id AND ms.status = 'pending'
          AND c.latitude IS NOT NULL
        ORDER BY ms.sequence_no LIMIT 1
      ) AS map_lat,
      (
        SELECT c.longitude FROM public.manifest_stops ms
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        JOIN public.customers c ON c.id = sd.customer_id
        WHERE ms.manifest_id = dm.id AND ms.status = 'pending'
          AND c.longitude IS NOT NULL
        ORDER BY ms.sequence_no LIMIT 1
      ) AS map_lng,
      (
        SELECT coalesce(jsonb_agg(row_to_json(s)::jsonb ORDER BY s.sequence_no), '[]'::jsonb)
        FROM (
          SELECT ms.sequence_no, c.name AS customer_name, sd.document_number,
                 sd.total_amount, ms.status::text AS stop_status,
                 public.sales_document_requires_cold_chain(ms.sales_document_id) AS requires_cold_chain
          FROM public.manifest_stops ms
          JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
          JOIN public.customers c ON c.id = sd.customer_id
          WHERE ms.manifest_id = dm.id AND ms.status = 'pending'
          ORDER BY ms.sequence_no
          LIMIT 3
        ) s
      ) AS next_stops
    FROM public.dispatch_manifests dm
    JOIN public.fleet_vehicles fv ON fv.id = dm.vehicle_id
    JOIN public.profiles pr ON pr.id = dm.driver_profile_id
    WHERE dm.status IN ('draft', 'dispatched', 'in_transit')
    ORDER BY dm.created_at DESC
  ) m;

  RETURN jsonb_build_object('manifests', v_manifests, 'as_of', now());
END;
$$;

-- ── 8. Manifest dispatch + SMS queue ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.mark_manifest_dispatched(p_manifest_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_manifest public.dispatch_manifests%ROWTYPE;
  v_base_url text;
  v_stop record;
  v_slug text;
  v_phone text;
  v_msg text;
  v_count int := 0;
BEGIN
  IF public.get_app_role() NOT IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager', 'store_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO v_manifest FROM public.dispatch_manifests WHERE id = p_manifest_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Manifest not found'; END IF;
  IF v_manifest.status NOT IN ('draft', 'dispatched') THEN
    RAISE EXCEPTION 'Manifest cannot be dispatched from status %', v_manifest.status;
  END IF;

  UPDATE public.dispatch_manifests
  SET status = 'dispatched', dispatched_at = now(), updated_at = now()
  WHERE id = p_manifest_id;

  v_base_url := coalesce(
    current_setting('app.portal_base_url', true),
    'https://app.wholesale.local'
  );

  FOR v_stop IN
    SELECT ms.id AS stop_id, sd.customer_id, c.name AS customer_name,
           c.contact_number, c.portal_tracking_slug
    FROM public.manifest_stops ms
    JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
    JOIN public.customers c ON c.id = sd.customer_id
    WHERE ms.manifest_id = p_manifest_id
  LOOP
    v_phone := nullif(trim(v_stop.contact_number), '');
    IF v_phone IS NULL THEN CONTINUE; END IF;

    v_slug := v_stop.portal_tracking_slug;
    IF v_slug IS NULL THEN
      v_slug := lower(substr(md5(v_stop.customer_id::text), 1, 12));
      UPDATE public.customers SET portal_tracking_slug = v_slug WHERE id = v_stop.customer_id;
    END IF;

    v_msg := format(
      'Your delivery from Wholesale Pharma is on the way (manifest %s). Track: %s/portal/track/%s',
      v_manifest.manifest_number,
      rtrim(v_base_url, '/'),
      v_slug
    );

    INSERT INTO public.outbound_sms_queue (
      manifest_id, customer_id, phone_number, message_body, tracking_url
    ) VALUES (
      p_manifest_id,
      v_stop.customer_id,
      v_phone,
      v_msg,
      rtrim(v_base_url, '/') || '/portal/track/' || v_slug
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'manifest_id', p_manifest_id,
    'status', 'dispatched',
    'sms_queued', v_count
  );
END;
$$;

-- Patch cashier queue to show B2B source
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
           o.settlement_type, o.created_at, o.order_source,
           c.name AS customer_name,
           coalesce(p.full_name, 'B2B Portal') AS agent_name,
           i.invoice_number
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
             o.paid_at, o.order_source, c.name AS customer_name, i.invoice_number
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

-- Public tracking page (SMS deep-link; slug is unguessable)
CREATE OR REPLACE FUNCTION public.get_portal_delivery_tracking(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
BEGIN
  SELECT id INTO v_customer_id
  FROM public.customers
  WHERE portal_tracking_slug = nullif(trim(p_slug), '');

  IF v_customer_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'customer_name', (SELECT name FROM public.customers WHERE id = v_customer_id),
    'active_deliveries', (
      SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.dispatched_at DESC NULLS LAST), '[]'::jsonb)
      FROM (
        SELECT dm.manifest_number,
               dm.status,
               dm.dispatched_at,
               fv.label AS vehicle_label,
               ms.sequence_no,
               ms.status AS stop_status,
               sd.document_number
        FROM public.manifest_stops ms
        JOIN public.dispatch_manifests dm ON dm.id = ms.manifest_id
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        LEFT JOIN public.fleet_vehicles fv ON fv.id = dm.vehicle_id
        WHERE sd.customer_id = v_customer_id
          AND dm.status IN ('dispatched', 'in_transit')
          AND ms.status <> 'delivered'
        ORDER BY dm.dispatched_at DESC NULLS LAST, ms.sequence_no
        LIMIT 20
      ) x
    ),
    'recent_deliveries', (
      SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.delivered_at DESC NULLS LAST), '[]'::jsonb)
      FROM (
        SELECT dm.manifest_number,
               ms.delivered_at,
               sd.document_number
        FROM public.manifest_stops ms
        JOIN public.dispatch_manifests dm ON dm.id = ms.manifest_id
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        WHERE sd.customer_id = v_customer_id
          AND ms.status = 'delivered'
        ORDER BY ms.delivered_at DESC NULLS LAST
        LIMIT 5
      ) x
    )
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_customer_portal_dashboard() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_customer_portal_catalog() TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_b2b_requisition(jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_predictive_restock_plan() TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_draft_purchase_order_from_restock(uuid[], int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_fleet_war_room_snapshot() TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_manifest_dispatched(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_portal_delivery_tracking(text) TO anon, authenticated;
