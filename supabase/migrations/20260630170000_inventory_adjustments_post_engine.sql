-- Inventory adjustments audit trail + post_physical_stock_take with pack→LSU math.

CREATE TABLE IF NOT EXISTS public.inventory_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id uuid NOT NULL REFERENCES public.products(id),
  batch_id uuid,
  stock_take_id uuid REFERENCES public.physical_stock_takes(id) ON DELETE SET NULL,
  stock_take_line_id uuid REFERENCES public.physical_stock_take_lines(id) ON DELETE SET NULL,
  variance_lsu numeric(18, 4) NOT NULL,
  quantity_before_lsu numeric(18, 4) NOT NULL DEFAULT 0,
  quantity_after_lsu numeric(18, 4) NOT NULL DEFAULT 0,
  reason_code text NOT NULL,
  reason_notes text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS inventory_adjustments_sku_idx
  ON public.inventory_adjustments (sku_id, created_at DESC);

CREATE INDEX IF NOT EXISTS inventory_adjustments_stock_take_idx
  ON public.inventory_adjustments (stock_take_id);

COMMENT ON TABLE public.inventory_adjustments IS
  'Immutable-style log of LSU inventory corrections (stock-take, cycle count, etc.).';

ALTER TABLE public.inventory_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS authenticated_all ON public.inventory_adjustments;
CREATE POLICY authenticated_all ON public.inventory_adjustments
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- Prefer products.units_per_pack for PACK counts (wholesale floor standard).
CREATE OR REPLACE FUNCTION public.resolve_trade_qty_to_lsu(
  p_sku_id uuid,
  p_qty numeric,
  p_uom_code text DEFAULT 'LSU'
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_uom text := upper(trim(coalesce(p_uom_code, 'LSU')));
  v_factor numeric;
BEGIN
  IF p_qty IS NULL OR p_qty < 0 THEN
    RETURN 0;
  END IF;

  IF v_uom IN ('LSU', 'PIECE', 'PIECES', 'EA', 'EACH', 'UNIT', 'UNITS') THEN
    RETURN p_qty;
  END IF;

  IF v_uom = 'PACK' THEN
    SELECT p.units_per_pack INTO v_factor FROM public.products p WHERE p.id = p_sku_id;
    IF v_factor IS NOT NULL AND v_factor > 0 THEN
      RETURN p_qty * v_factor;
    END IF;
  END IF;

  SELECT m.lsu_per_package INTO v_factor
  FROM public.unit_conversion_matrix m
  WHERE m.sku_id = p_sku_id
    AND upper(m.uom_code) = v_uom
  LIMIT 1;

  IF (v_factor IS NULL OR v_factor <= 0) AND v_uom = 'PACK' THEN
    SELECT p.units_per_pack INTO v_factor FROM public.products p WHERE p.id = p_sku_id;
  END IF;

  IF v_factor IS NULL OR v_factor <= 0 THEN
    RAISE EXCEPTION 'No LSU conversion for SKU % and UOM % (check units_per_pack or unit_conversion_matrix)', p_sku_id, p_uom_code;
  END IF;

  RETURN p_qty * v_factor;
END;
$$;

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

GRANT EXECUTE ON FUNCTION public.post_physical_stock_take(uuid) TO authenticated;

-- Reorder alerts for admin dashboard (on-hand LSU vs min reorder).
CREATE OR REPLACE FUNCTION public.get_reorder_stock_alerts()
RETURNS TABLE (
  sku_id uuid,
  brand_name text,
  min_qty_lsu numeric,
  on_hand_lsu numeric,
  shortfall_lsu numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    rl.sku_id,
    p.brand_name,
    rl.min_qty_lsu,
    coalesce(sum(b.units_on_hand_lsu) FILTER (WHERE b.status = 'available'), 0) AS on_hand_lsu,
    greatest(rl.min_qty_lsu - coalesce(sum(b.units_on_hand_lsu) FILTER (WHERE b.status = 'available'), 0), 0) AS shortfall_lsu
  FROM public.sku_reorder_levels rl
  JOIN public.products p ON p.id = rl.sku_id
  LEFT JOIN public.stock_batches b ON b.sku_id = rl.sku_id
  GROUP BY rl.sku_id, p.brand_name, rl.min_qty_lsu
  HAVING coalesce(sum(b.units_on_hand_lsu) FILTER (WHERE b.status = 'available'), 0) <= rl.min_qty_lsu
  ORDER BY shortfall_lsu DESC, p.brand_name;
$$;

GRANT EXECUTE ON FUNCTION public.get_reorder_stock_alerts() TO authenticated;
