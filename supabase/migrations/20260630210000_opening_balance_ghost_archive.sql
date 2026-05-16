-- Opening balance registration, pack-conversion guardrails, legacy ghost invoice archive.

-- ── 1. Ghost invoice archive columns ─────────────────────────────────────────
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS migration_archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS migration_archive_reason text;

COMMENT ON COLUMN public.invoices.migration_archived_at IS
  'Set when a legacy header-only import is excluded from live AR / sales reporting.';
COMMENT ON COLUMN public.invoices.migration_archive_reason IS
  'Human-readable reason for migration archive (e.g. erp_import ghost superseded).';

-- Archive legacy CSV/ERP header imports (no DELETE — GxP-safe).
UPDATE public.invoices
SET
  migration_archived_at = COALESCE(migration_archived_at, now()),
  migration_archive_reason = COALESCE(
    migration_archive_reason,
    'Legacy ERP CSV import (ghost header) — archived for SKU-based migration'
  )
WHERE source = 'erp_import'
  AND deleted_at IS NULL
  AND migration_archived_at IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'gxp_is_current'
  ) THEN
    UPDATE public.invoices
    SET gxp_is_current = false
    WHERE source = 'erp_import'
      AND deleted_at IS NULL
      AND migration_archived_at IS NOT NULL
      AND gxp_is_current = true;
  END IF;
END $$;

-- ── 2. Pack / LSU conversion guard ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.sku_has_pack_conversion(p_sku_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.products p
    WHERE p.id = p_sku_id
      AND p.units_per_pack IS NOT NULL
      AND p.units_per_pack > 0
  )
  OR EXISTS (
    SELECT 1 FROM public.unit_conversion_matrix m
    WHERE m.sku_id = p_sku_id
      AND (
        upper(m.uom_code) = 'PACK'
        OR m.tier_rank = 1
      )
      AND m.lsu_per_package > 0
  );
$$;

CREATE OR REPLACE FUNCTION public.assert_sku_has_pack_conversion(p_sku_id uuid)
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  IF NOT public.sku_has_pack_conversion(p_sku_id) THEN
    RAISE EXCEPTION 'SKU % has no pack conversion — set products.units_per_pack or unit_conversion_matrix PACK tier before registering stock',
      p_sku_id
      USING ERRCODE = 'P0001';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sku_has_pack_conversion(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assert_sku_has_pack_conversion(uuid) TO authenticated;

-- ── 3. Opening balance batch registration ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.register_opening_stock_batch(
  p_sku_id uuid,
  p_batch_number text,
  p_expiry_date date,
  p_landed_cost_per_lsu numeric,
  p_quantity numeric,
  p_uom_code text DEFAULT 'PACK',
  p_bin_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_lsu numeric;
  v_batch_id uuid;
  v_existing uuid;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN (
    'store_manager', 'wholesale_manager', 'accounting_assistant', 'accountant', 'admin', 'ceo'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  IF p_batch_number IS NULL OR length(trim(p_batch_number)) = 0 THEN
    RAISE EXCEPTION 'Batch number is required';
  END IF;

  IF p_expiry_date IS NULL THEN
    RAISE EXCEPTION 'Expiry date is required';
  END IF;

  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Opening quantity must be positive';
  END IF;

  PERFORM public.assert_sku_has_pack_conversion(p_sku_id);

  v_lsu := public.resolve_trade_qty_to_lsu(p_sku_id, p_quantity, coalesce(nullif(trim(p_uom_code), ''), 'PACK'));

  SELECT b.id INTO v_existing
  FROM public.stock_batches b
  WHERE b.sku_id = p_sku_id
    AND lower(trim(b.batch_number)) = lower(trim(p_batch_number))
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'Batch % already exists for this SKU', trim(p_batch_number);
  END IF;

  INSERT INTO public.stock_batches (
    sku_id,
    batch_number,
    expiry_date,
    received_at,
    units_on_hand_lsu,
    bin_id,
    status
  ) VALUES (
    p_sku_id,
    trim(p_batch_number),
    p_expiry_date,
    CURRENT_DATE,
    v_lsu,
    p_bin_id,
    'available'
  )
  RETURNING id INTO v_batch_id;

  -- Legacy pharma columns when present
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'units_remaining'
  ) THEN
    UPDATE public.stock_batches
    SET
      total_units = v_lsu,
      units_remaining = v_lsu,
      landed_cost_unit = coalesce(p_landed_cost_per_lsu, 0)
    WHERE id = v_batch_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'landed_cost_unit'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'units_remaining'
  ) THEN
    UPDATE public.stock_batches
    SET landed_cost_unit = coalesce(p_landed_cost_per_lsu, 0)
    WHERE id = v_batch_id;
  END IF;

  INSERT INTO public.inventory_adjustments (
    sku_id,
    batch_id,
    variance_lsu,
    quantity_before_lsu,
    quantity_after_lsu,
    reason_code,
    reason_notes,
    created_by
  ) VALUES (
    p_sku_id,
    v_batch_id,
    v_lsu,
    0,
    v_lsu,
    'Opening Balance Migration',
    coalesce(p_notes, 'Opening balance — ' || trim(p_batch_number)),
    auth.uid()
  );

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'sku_id', p_sku_id,
    'batch_number', trim(p_batch_number),
    'quantity_lsu', v_lsu,
    'landed_cost_per_lsu', coalesce(p_landed_cost_per_lsu, 0)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_opening_stock_batch(
  uuid, text, date, numeric, numeric, text, uuid, text
) TO authenticated;

CREATE OR REPLACE FUNCTION public.register_opening_stock_batches_bulk(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row jsonb;
  v_ok int := 0;
  v_fail int := 0;
  v_errors jsonb := '[]'::jsonb;
  v_result jsonb;
BEGIN
  IF p_rows IS NULL OR jsonb_array_length(p_rows) = 0 THEN
    RETURN jsonb_build_object('imported', 0, 'failed', 0, 'errors', '[]'::jsonb);
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    BEGIN
      v_result := public.register_opening_stock_batch(
        (v_row->>'sku_id')::uuid,
        v_row->>'batch_number',
        (v_row->>'expiry_date')::date,
        coalesce((v_row->>'landed_cost_per_lsu')::numeric, 0),
        (v_row->>'quantity')::numeric,
        coalesce(v_row->>'uom_code', 'PACK'),
        NULLIF(v_row->>'bin_id', '')::uuid,
        v_row->>'notes'
      );
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      v_fail := v_fail + 1;
      v_errors := v_errors || jsonb_build_array(
        jsonb_build_object(
          'batch_number', v_row->>'batch_number',
          'error', SQLERRM
        )
      );
    END;
  END LOOP;

  RETURN jsonb_build_object('imported', v_ok, 'failed', v_fail, 'errors', v_errors);
END;
$$;

GRANT EXECUTE ON FUNCTION public.register_opening_stock_batches_bulk(jsonb) TO authenticated;

-- Guard stock-take posting as well
CREATE OR REPLACE FUNCTION public.post_physical_stock_take(p_stock_take_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_take public.physical_stock_takes%ROWTYPE;
  v_line record;
  v_entered numeric;
  v_counted_lsu numeric;
  v_variance numeric;
  v_remaining numeric;
  v_batch record;
  v_target_batch_id uuid;
  v_before numeric;
  v_after numeric;
  v_lines_posted int := 0;
  v_batches_touched int := 0;
  v_adjustments int := 0;
  v_reason text := 'Physical Count Discrepancy';
BEGIN
  SELECT * INTO v_take FROM public.physical_stock_takes WHERE id = p_stock_take_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock take not found';
  END IF;
  IF v_take.status <> 'open' THEN
    RAISE EXCEPTION 'Stock take % is not open (status=%)', v_take.take_number, v_take.status;
  END IF;

  FOR v_line IN
    SELECT * FROM public.physical_stock_take_lines
    WHERE stock_take_id = p_stock_take_id
    ORDER BY id
  LOOP
    PERFORM public.assert_sku_has_pack_conversion(v_line.sku_id);

    v_entered := coalesce(v_line.counted_qty_entered, v_line.counted_qty_lsu);
    v_counted_lsu := public.resolve_trade_qty_to_lsu(
      v_line.sku_id,
      v_entered,
      coalesce(nullif(trim(v_line.count_uom_code), ''), 'PACK')
    );

    UPDATE public.physical_stock_take_lines
    SET
      counted_qty_lsu = v_counted_lsu,
      counted_qty_entered = v_entered
    WHERE id = v_line.id;

    v_variance := v_counted_lsu - v_line.system_qty_lsu;
    v_lines_posted := v_lines_posted + 1;

    IF abs(v_variance) < 0.0001 THEN
      CONTINUE;
    END IF;

    IF v_line.batch_id IS NOT NULL THEN
      SELECT units_on_hand_lsu INTO v_before FROM public.stock_batches WHERE id = v_line.batch_id;
      v_after := GREATEST(0, coalesce(v_before, 0) + v_variance);
      UPDATE public.stock_batches
      SET units_on_hand_lsu = v_after, updated_at = now()
      WHERE id = v_line.batch_id;

      INSERT INTO public.inventory_adjustments (
        sku_id, batch_id, stock_take_id, stock_take_line_id,
        variance_lsu, quantity_before_lsu, quantity_after_lsu,
        reason_code, reason_notes, created_by
      ) VALUES (
        v_line.sku_id, v_line.batch_id, p_stock_take_id, v_line.id,
        v_variance, coalesce(v_before, 0), v_after,
        v_reason, v_take.take_number, v_take.counted_by
      );
      v_adjustments := v_adjustments + 1;
      v_batches_touched := v_batches_touched + 1;
    ELSE
      v_remaining := v_variance;
      IF v_remaining < 0 THEN
        FOR v_batch IN
          SELECT id, units_on_hand_lsu
          FROM public.stock_batches
          WHERE sku_id = v_line.sku_id
            AND status = 'available'
            AND units_on_hand_lsu > 0
          ORDER BY expiry_date ASC NULLS LAST, received_at ASC NULLS LAST
        LOOP
          EXIT WHEN v_remaining >= -0.0001;
          v_before := v_batch.units_on_hand_lsu;
          IF v_batch.units_on_hand_lsu + v_remaining >= 0 THEN
            v_after := v_batch.units_on_hand_lsu + v_remaining;
            UPDATE public.stock_batches
            SET units_on_hand_lsu = v_after, updated_at = now()
            WHERE id = v_batch.id;
            v_remaining := 0;
          ELSE
            v_after := 0;
            v_remaining := v_remaining + v_batch.units_on_hand_lsu;
            UPDATE public.stock_batches
            SET units_on_hand_lsu = 0, updated_at = now()
            WHERE id = v_batch.id;
          END IF;

          INSERT INTO public.inventory_adjustments (
            sku_id, batch_id, stock_take_id, stock_take_line_id,
            variance_lsu, quantity_before_lsu, quantity_after_lsu,
            reason_code, reason_notes, created_by
          ) VALUES (
            v_line.sku_id, v_batch.id, p_stock_take_id, v_line.id,
            v_after - v_before, v_before, v_after,
            v_reason, v_take.take_number, v_take.counted_by
          );
          v_adjustments := v_adjustments + 1;
          v_batches_touched := v_batches_touched + 1;
        END LOOP;
      ELSE
        SELECT b.id, b.units_on_hand_lsu INTO v_target_batch_id, v_before
        FROM public.stock_batches b
        WHERE b.sku_id = v_line.sku_id
          AND b.status = 'available'
        ORDER BY b.expiry_date DESC NULLS LAST, b.received_at DESC NULLS LAST
        LIMIT 1;

        IF v_target_batch_id IS NOT NULL THEN
          v_after := coalesce(v_before, 0) + v_remaining;
          UPDATE public.stock_batches
          SET units_on_hand_lsu = v_after, updated_at = now()
          WHERE id = v_target_batch_id;

          INSERT INTO public.inventory_adjustments (
            sku_id, batch_id, stock_take_id, stock_take_line_id,
            variance_lsu, quantity_before_lsu, quantity_after_lsu,
            reason_code, reason_notes, created_by
          ) VALUES (
            v_line.sku_id, v_target_batch_id, p_stock_take_id, v_line.id,
            v_remaining, coalesce(v_before, 0), v_after,
            v_reason, v_take.take_number, v_take.counted_by
          );
          v_adjustments := v_adjustments + 1;
          v_batches_touched := v_batches_touched + 1;
        END IF;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.physical_stock_takes
  SET status = 'posted', posted_at = now()
  WHERE id = p_stock_take_id;

  RETURN jsonb_build_object(
    'stock_take_id', p_stock_take_id,
    'lines_posted', v_lines_posted,
    'batches_touched', v_batches_touched,
    'adjustments_logged', v_adjustments
  );
END;
$$;

-- ── 4. Exclude archived ghosts from AR aging view ────────────────────────────
CREATE OR REPLACE VIEW public.v_invoice_aging
WITH (security_invoker = true)
AS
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
FROM public.invoices i
JOIN public.customers c ON c.id = i.customer_id
WHERE c.is_active = true
  AND i.deleted_at IS NULL
  AND i.migration_archived_at IS NULL
  AND coalesce(i.gxp_is_current, true) = true;

-- ── 5. Wholesale dashboard + rep battle exclude archived ghosts ─────────────
CREATE OR REPLACE FUNCTION public.get_wholesale_dashboard_overview(
  p_rep_profile_id uuid DEFAULT NULL,
  p_rate_ssp_per_usd numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate numeric;
  v_cash_target_usd numeric := 0;
  v_cash_target_ssp numeric := 0;
  v_collected_today_usd numeric := 0;
  v_stock_out jsonb;
  v_unreconciled jsonb;
BEGIN
  v_rate := COALESCE(
    p_rate_ssp_per_usd,
    (SELECT rate FROM public.forex_rates ORDER BY effective_date DESC NULLS LAST LIMIT 1),
    1
  );

  SELECT COALESCE(SUM(target_usd), 0), COALESCE(SUM(target_ssp), 0)
  INTO v_cash_target_usd, v_cash_target_ssp
  FROM public.rep_daily_collection_targets
  WHERE target_date = CURRENT_DATE
    AND (p_rep_profile_id IS NULL OR rep_profile_id = p_rep_profile_id);

  SELECT COALESCE(SUM(COALESCE(submitted_usd, net_sales_usd, 0)), 0)
  INTO v_collected_today_usd
  FROM public.daily_collections
  WHERE date = CURRENT_DATE
    AND status = 'confirmed'
    AND deleted_at IS NULL
    AND (p_rep_profile_id IS NULL OR submitted_by = p_rep_profile_id);

  SELECT COALESCE(jsonb_agg(row_to_json(x)), '[]'::jsonb)
  INTO v_stock_out
  FROM (
    SELECT p.id AS sku_id, p.brand_name, rl.min_qty_lsu,
      COALESCE(SUM(b.units_on_hand_lsu), 0) AS on_hand_lsu
    FROM public.sku_reorder_levels rl
    JOIN public.products p ON p.id = rl.sku_id
    LEFT JOIN public.stock_batches b ON b.sku_id = rl.sku_id AND b.status = 'available'
    GROUP BY p.id, p.brand_name, rl.min_qty_lsu
    HAVING COALESCE(SUM(b.units_on_hand_lsu), 0) < rl.min_qty_lsu
    ORDER BY on_hand_lsu ASC
    LIMIT 25
  ) x;

  SELECT COALESCE(jsonb_agg(row_to_json(u)), '[]'::jsonb)
  INTO v_unreconciled
  FROM (
    SELECT rep_profile_id, full_name, app_role, custody_usd, custody_ssp, custody_usd_equiv
    FROM public.v_cash_in_custody
    WHERE custody_usd_equiv > 1000
      AND (p_rep_profile_id IS NULL OR rep_profile_id = p_rep_profile_id)
    ORDER BY custody_usd_equiv DESC
    LIMIT 15
  ) u;

  RETURN jsonb_build_object(
    'cash_to_collect', jsonb_build_object(
      'target_usd', v_cash_target_usd,
      'target_ssp', v_cash_target_ssp,
      'collected_today_usd', v_collected_today_usd,
      'remaining_usd', GREATEST(v_cash_target_usd - v_collected_today_usd, 0)
    ),
    'stock_out_risks', v_stock_out,
    'unreconciled_cash', v_unreconciled,
    'open_ar_usd', (
      SELECT coalesce(sum(i.balance_due), 0)
      FROM public.invoices i
      WHERE i.deleted_at IS NULL
        AND i.migration_archived_at IS NULL
        AND i.payment_status IN ('due', 'partial')
        AND i.currency = 'USD'
    )
  );
END;
$$;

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
      AND deleted_at IS NULL
      AND migration_archived_at IS NULL
    GROUP BY created_by
  ),
  arrears AS (
    SELECT i.created_by AS rep_profile_id,
      COALESCE(SUM(i.balance_due), 0) AS arrears_usd
    FROM public.invoices i
    WHERE i.payment_status IN ('due', 'partial')
      AND i.created_by IS NOT NULL
      AND i.deleted_at IS NULL
      AND i.migration_archived_at IS NULL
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
