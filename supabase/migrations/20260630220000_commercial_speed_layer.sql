-- Commercial speed layer: live inventory dashboard, FEFO peek, quick POS sale.

-- ── 1. Live inventory dashboard ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_live_inventory_dashboard(p_search text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_search text := lower(trim(coalesce(p_search, '')));
  v_summary jsonb;
  v_products jsonb;
BEGIN
  SELECT jsonb_build_object(
    'total_stock_value', coalesce(sum(
      b.units_on_hand_lsu * coalesce(nullif(b.landed_cost_unit, 0), 0)
    ), 0),
    'total_skus', count(DISTINCT b.sku_id),
    'total_lsu', coalesce(sum(b.units_on_hand_lsu), 0),
    'expiring_30_days_lsu', coalesce(sum(b.units_on_hand_lsu) FILTER (
      WHERE b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + 30
    ), 0),
    'expiring_60_days_lsu', coalesce(sum(b.units_on_hand_lsu) FILTER (
      WHERE b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + 60
    ), 0),
    'expiring_90_days_lsu', coalesce(sum(b.units_on_hand_lsu) FILTER (
      WHERE b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + 90
    ), 0),
    'expiring_30_sku_count', count(DISTINCT b.sku_id) FILTER (
      WHERE b.expiry_date IS NOT NULL AND b.expiry_date <= CURRENT_DATE + 30 AND b.units_on_hand_lsu > 0
    )
  )
  INTO v_summary
  FROM public.stock_batches b
  WHERE coalesce(b.status, 'available') = 'available'
    AND b.units_on_hand_lsu > 0;

  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.brand_name), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT
      p.id AS sku_id,
      p.brand_name,
      coalesce(left(trim(p.atc_code), 1), '?') AS category_code,
      CASE left(trim(coalesce(p.atc_code, '')), 1)
        WHEN 'J' THEN 'Anti-infectives'
        WHEN 'P' THEN 'Antiparasitics'
        WHEN 'N' THEN 'Nervous system'
        WHEN 'A' THEN 'Alimentary'
        WHEN 'C' THEN 'Cardiovascular'
        ELSE coalesce(nullif(trim(p.atc_code), ''), 'Uncoded')
      END AS category_label,
      coalesce(sum(b.units_on_hand_lsu), 0) AS total_lsu_on_hand,
      coalesce(p.units_per_pack, 1) AS units_per_pack,
      round(coalesce(sum(b.units_on_hand_lsu), 0) / greatest(coalesce(p.units_per_pack, 1), 1), 2) AS total_packs_on_hand,
      CASE WHEN sum(b.units_on_hand_lsu) > 0 THEN
        round(
          sum(b.units_on_hand_lsu * coalesce(nullif(b.landed_cost_unit, 0), 0))
          / sum(b.units_on_hand_lsu),
          4
        )
      ELSE 0 END AS avg_landed_cost_per_lsu,
      round(coalesce(sum(b.units_on_hand_lsu * coalesce(nullif(b.landed_cost_unit, 0), 0)), 0), 2) AS stock_value,
      min(b.expiry_date) AS nearest_expiry
    FROM public.products p
    JOIN public.stock_batches b ON b.sku_id = p.id
    WHERE p.deleted_at IS NULL
      AND coalesce(b.status, 'available') = 'available'
      AND b.units_on_hand_lsu > 0
      AND (
        v_search = ''
        OR lower(p.brand_name) LIKE '%' || v_search || '%'
        OR lower(coalesce(p.atc_code, '')) LIKE '%' || v_search || '%'
        OR lower(coalesce(p.generic_name, '')) LIKE '%' || v_search || '%'
      )
    GROUP BY p.id, p.brand_name, p.atc_code, p.generic_name, p.units_per_pack
    ORDER BY p.brand_name
    LIMIT 500
  ) x;

  RETURN jsonb_build_object('summary', v_summary, 'products', v_products);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_live_inventory_dashboard(text) TO authenticated;

-- ── 2. FEFO batch peek for POS cart ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.peek_fefo_batch_for_sku(
  p_sku_id uuid,
  p_quantity_lsu numeric DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch record;
  v_price numeric;
BEGIN
  SELECT b.id, b.batch_number, b.expiry_date, b.units_on_hand_lsu,
         coalesce(nullif(b.landed_cost_unit, 0), 0) AS landed_cost_unit
  INTO v_batch
  FROM public.stock_batches b
  WHERE b.sku_id = p_sku_id
    AND coalesce(b.status, 'available') = 'available'
    AND b.units_on_hand_lsu >= greatest(p_quantity_lsu, 0.0001)
  ORDER BY b.expiry_date ASC NULLS LAST, b.received_at ASC NULLS LAST, b.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No available FEFO batch with sufficient stock');
  END IF;

  SELECT coalesce(p.min_wholesale_price, p.target_retail_price, 0)
  INTO v_price
  FROM public.products p WHERE p.id = p_sku_id;

  RETURN jsonb_build_object(
    'ok', true,
    'batch_id', v_batch.id,
    'batch_number', v_batch.batch_number,
    'expiry_date', v_batch.expiry_date,
    'units_on_hand_lsu', v_batch.units_on_hand_lsu,
    'landed_cost_unit', v_batch.landed_cost_unit,
    'suggested_unit_price', v_price
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.peek_fefo_batch_for_sku(uuid, numeric) TO authenticated;

-- ── 3. Quick POS sale (invoice + FEFO + optional cash custody) ───────────────
CREATE OR REPLACE FUNCTION public.create_quick_pos_sale(
  p_customer_id uuid,
  p_lines jsonb,
  p_payment_mode text,
  p_amount_paid numeric DEFAULT 0,
  p_currency text DEFAULT 'USD',
  p_invoice_number text DEFAULT NULL,
  p_collected_by uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_inv_id uuid;
  v_inv_num text;
  v_line jsonb;
  v_total numeric := 0;
  v_line_id uuid;
  v_paid numeric := 0;
  v_collector uuid;
  v_payment_id uuid;
  v_mode text := lower(trim(coalesce(p_payment_mode, 'credit')));
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN (
    'sales_representative', 'marketing_representative', 'wholesale_manager',
    'store_manager', 'accounting_assistant', 'accountant', 'admin', 'ceo'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Cart is empty';
  END IF;

  v_collector := coalesce(p_collected_by, auth.uid());
  v_inv_num := coalesce(
    nullif(trim(p_invoice_number), ''),
    'QS-' || to_char(now(), 'YYYYMMDD-HH24MISS')
  );

  IF EXISTS (SELECT 1 FROM public.invoices WHERE invoice_number = v_inv_num AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Invoice number % already exists', v_inv_num;
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_total := v_total + coalesce((v_line->>'line_total')::numeric, 0);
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

  INSERT INTO public.invoices (
    customer_id, invoice_number, invoice_date, due_date,
    total_amount, total_paid, payment_status, currency,
    source, created_by, payment_terms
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
         ELSE 'credit'::public.invoice_payment_terms END
  )
  RETURNING id INTO v_inv_id;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO public.invoice_line_items (
      invoice_id, sku_id, quantity, sell_uom_code, unit_price,
      line_discount_percent, line_discount_amount, bonus_qty_lsu, line_total, line_kind
    ) VALUES (
      v_inv_id,
      (v_line->>'sku_id')::uuid,
      coalesce((v_line->>'quantity')::numeric, 1),
      coalesce(v_line->>'sell_uom_code', 'LSU'),
      coalesce((v_line->>'unit_price')::numeric, 0),
      0, 0, 0,
      coalesce((v_line->>'line_total')::numeric, 0),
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
    'total_amount', v_total,
    'total_paid', CASE WHEN v_mode = 'cash' THEN v_total ELSE v_paid END,
    'payment_mode', v_mode
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_quick_pos_sale(
  uuid, jsonb, text, numeric, text, text, uuid
) TO authenticated;
