-- AI Price Optimizer & Rep Gamification Engine

-- ── 1. Forex slide (SSP per USD movement in 48h) ─────────────────────────────
CREATE OR REPLACE FUNCTION public._forex_slide_pct_48h()
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH latest AS (
    SELECT rate FROM public.forex_rates ORDER BY created_at DESC LIMIT 1
  ),
  prior AS (
    SELECT rate
    FROM public.forex_rates
    WHERE created_at <= now() - interval '48 hours'
    ORDER BY created_at DESC
    LIMIT 1
  )
  SELECT CASE
    WHEN (SELECT rate FROM prior) IS NULL OR (SELECT rate FROM prior) <= 0 THEN 0
    ELSE round(
      abs(((SELECT rate FROM latest) - (SELECT rate FROM prior)) / (SELECT rate FROM prior)) * 100,
      2
    )
  END;
$$;

-- ── 2. AI price recommendations ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_ai_price_recommendations(p_limit int DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_forex_slide numeric;
  v_locked_rate numeric;
  v_recs jsonb;
BEGIN
  PERFORM public.refresh_inventory_velocity_engine();

  v_forex_slide := public._forex_slide_pct_48h();
  v_locked_rate := public.resolve_locked_rate_for_payment(NULL);

  WITH velocity AS (
    SELECT
      li.sku_id,
      coalesce(sum(li.quantity), 0) / 30.0 AS units_per_day
    FROM public.invoice_line_items li
    JOIN public.invoices inv ON inv.id = li.invoice_id AND inv.deleted_at IS NULL
    WHERE inv.invoice_date >= CURRENT_DATE - 30
    GROUP BY li.sku_id
  ),
  stock AS (
    SELECT
      b.sku_id,
      coalesce(sum(b.units_on_hand_lsu), 0) AS stock_level_lsu,
      CASE WHEN sum(b.units_on_hand_lsu) > 0 THEN
        round(sum(b.units_on_hand_lsu * coalesce(nullif(b.landed_cost_unit, 0), 0)) / sum(b.units_on_hand_lsu), 4)
      ELSE 0 END AS landed_cost,
      min(b.expiry_date) AS nearest_expiry
    FROM public.stock_batches b
    WHERE coalesce(b.status, 'available') = 'available'
      AND b.units_on_hand_lsu > 0
    GROUP BY b.sku_id
  ),
  priced AS (
    SELECT
      p.id AS sku_id,
      p.brand_name,
      coalesce(v.units_per_day, 0) AS inventory_velocity,
      coalesce(s.stock_level_lsu, 0) AS stock_level_lsu,
      coalesce(s.landed_cost, 0) AS landed_cost,
      coalesce(p.min_wholesale_price, p.target_retail_price, 0) AS list_price,
      s.nearest_expiry,
      CASE
        WHEN coalesce(v.units_per_day, 0) > 0
          THEN round(coalesce(s.stock_level_lsu, 0) / v.units_per_day, 1)
        ELSE 9999
      END AS days_of_supply
    FROM public.products p
    LEFT JOIN velocity v ON v.sku_id = p.id
    LEFT JOIN stock s ON s.sku_id = p.id
    WHERE p.deleted_at IS NULL
      AND coalesce(s.stock_level_lsu, 0) > 0
  ),
  classified AS (
    SELECT
      pr.*,
      CASE
        WHEN pr.inventory_velocity >= 1.0 AND pr.days_of_supply < 21 THEN 'price_up'
        WHEN pr.inventory_velocity < 0.15 AND pr.stock_level_lsu > 0 THEN 'promotional_discount'
        WHEN pr.days_of_supply > 120 THEN 'promotional_discount'
        WHEN v_forex_slide > 3 THEN 'risk_adjusted'
        ELSE NULL
      END AS base_recommendation,
      CASE
        WHEN pr.inventory_velocity >= 1.0 AND pr.days_of_supply < 21 THEN 12.5
        WHEN pr.inventory_velocity < 0.15 THEN -15.0
        WHEN pr.days_of_supply > 120 THEN -10.0
        ELSE 0
      END AS base_adjustment_pct
    FROM priced pr
  ),
  final AS (
    SELECT
      c.sku_id,
      c.brand_name,
      c.inventory_velocity,
      c.stock_level_lsu,
      c.landed_cost,
      c.list_price,
      c.days_of_supply,
      c.nearest_expiry,
      CASE
        WHEN v_forex_slide > 3 AND c.base_recommendation IS NOT NULL THEN 'risk_adjusted'
        WHEN v_forex_slide > 3 THEN 'risk_adjusted'
        ELSE c.base_recommendation
      END AS recommendation_type,
      CASE
        WHEN v_forex_slide > 3 THEN
          coalesce(c.base_adjustment_pct, 0) + round(v_forex_slide * 0.5, 1)
        ELSE c.base_adjustment_pct
      END AS suggested_adjustment_pct,
      CASE
        WHEN c.base_recommendation = 'price_up' THEN
          'High velocity with low cover — raise price to protect margin before stock-out.'
        WHEN c.base_recommendation = 'promotional_discount' THEN
          'Stagnant or slow-moving stock — promotional discount to free working capital.'
        WHEN v_forex_slide > 3 THEN
          format('SSP moved %s%% in 48h — risk-adjust pricing against replacement cost.', v_forex_slide)
        ELSE NULL
      END AS rationale
    FROM classified c
    WHERE c.base_recommendation IS NOT NULL OR v_forex_slide > 3
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sku_id', f.sku_id,
        'brand_name', f.brand_name,
        'recommendation_type', f.recommendation_type,
        'inventory_velocity', f.inventory_velocity,
        'stock_level_lsu', f.stock_level_lsu,
        'landed_cost', f.landed_cost,
        'list_price', f.list_price,
        'days_of_supply', f.days_of_supply,
        'nearest_expiry', f.nearest_expiry,
        'suggested_adjustment_pct', f.suggested_adjustment_pct,
        'suggested_unit_price',
          round(greatest(f.list_price * (1 + f.suggested_adjustment_pct / 100.0), f.landed_cost * 1.05), 4),
        'forex_slide_pct', v_forex_slide,
        'forex_risk_adjusted', v_forex_slide > 3,
        'locked_rate_ssp_per_usd', v_locked_rate,
        'rationale', f.rationale
      )
      ORDER BY
        CASE f.recommendation_type
          WHEN 'risk_adjusted' THEN 1
          WHEN 'price_up' THEN 2
          ELSE 3
        END,
        f.inventory_velocity DESC
    ),
    '[]'::jsonb
  )
  INTO v_recs
  FROM (
    SELECT * FROM final
    ORDER BY
      CASE recommendation_type WHEN 'risk_adjusted' THEN 1 WHEN 'price_up' THEN 2 ELSE 3 END,
      inventory_velocity DESC
    LIMIT greatest(p_limit, 1)
  ) f;

  RETURN jsonb_build_object(
    'forex_slide_pct', v_forex_slide,
    'forex_risk_window_hours', 48,
    'recommendations', v_recs
  );
END;
$$;

-- ── 3. Rep XP (rolling 90d for rank; leaderboard uses calendar week) ─────────
CREATE OR REPLACE FUNCTION public._rep_xp_for_profile(
  p_profile_id uuid,
  p_from date,
  p_to date
)
RETURNS int
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sales_xp int := 0;
  v_aged_xp int := 0;
  v_cold_xp int := 0;
BEGIN
  IF p_profile_id IS NULL THEN
    RETURN 0;
  END IF;

  SELECT coalesce(floor(sum(inv.total_amount) / 100.0)::int, 0)
  INTO v_sales_xp
  FROM public.invoices inv
  WHERE inv.deleted_at IS NULL
    AND inv.invoice_date >= p_from
    AND inv.invoice_date <= p_to
    AND (inv.created_by = p_profile_id OR inv.collected_by = p_profile_id);

  SELECT coalesce(count(DISTINCT ip.id) * 50, 0)
  INTO v_aged_xp
  FROM public.invoice_payments ip
  JOIN public.invoice_payment_lines ipl ON ipl.payment_id = ip.id
  JOIN public.invoices inv ON inv.id = ipl.invoice_id AND inv.deleted_at IS NULL
  WHERE ip.status = 'confirmed'
    AND ip.payment_date >= p_from
    AND ip.payment_date <= p_to
    AND ip.collected_by = p_profile_id
    AND (ip.payment_date - inv.invoice_date) > 30;

  SELECT coalesce(count(*) * 100, 0)
  INTO v_cold_xp
  FROM public.dispatch_manifests dm
  WHERE dm.driver_profile_id = p_profile_id
    AND dm.status = 'completed'
    AND dm.completed_at::date >= p_from
    AND dm.completed_at::date <= p_to
    AND EXISTS (
      SELECT 1
      FROM public.manifest_stops ms
      WHERE ms.manifest_id = dm.id
        AND public.sales_document_requires_cold_chain(ms.sales_document_id)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.manifest_stops ms
      WHERE ms.manifest_id = dm.id
        AND public.sales_document_requires_cold_chain(ms.sales_document_id)
        AND (
          ms.status <> 'delivered'
          OR ms.delivery_temp_celsius IS NULL
          OR ms.delivery_temp_celsius < 2
          OR ms.delivery_temp_celsius > 8
        )
    );

  RETURN v_sales_xp + v_aged_xp + v_cold_xp;
END;
$$;

CREATE OR REPLACE FUNCTION public._rep_rank_from_xp(p_xp int)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_xp >= 1500 THEN jsonb_build_object(
      'rank_name', 'Platinum Distributor', 'rank_level', 4,
      'xp_floor', 1500, 'xp_ceiling', NULL, 'xp_to_next', 0, 'progress_pct', 100
    )
    WHEN p_xp >= 600 THEN jsonb_build_object(
      'rank_name', 'Gold Distributor', 'rank_level', 3,
      'xp_floor', 600, 'xp_ceiling', 1499,
      'xp_to_next', 1500 - p_xp,
      'progress_pct', round(((p_xp - 600)::numeric / 900) * 100, 1)
    )
    WHEN p_xp >= 200 THEN jsonb_build_object(
      'rank_name', 'Silver Distributor', 'rank_level', 2,
      'xp_floor', 200, 'xp_ceiling', 599,
      'xp_to_next', 600 - p_xp,
      'progress_pct', round(((p_xp - 200)::numeric / 400) * 100, 1)
    )
    ELSE jsonb_build_object(
      'rank_name', 'Bronze Distributor', 'rank_level', 1,
      'xp_floor', 0, 'xp_ceiling', 199,
      'xp_to_next', 200 - p_xp,
      'progress_pct', round((p_xp::numeric / 200) * 100, 1)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.get_rep_xp_profile(p_profile_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pid uuid := coalesce(p_profile_id, auth.uid());
  v_xp_90 int;
  v_xp_week int;
  v_rank jsonb;
  v_breakdown jsonb;
BEGIN
  v_xp_90 := public._rep_xp_for_profile(v_pid, CURRENT_DATE - 90, CURRENT_DATE);
  v_xp_week := public._rep_xp_for_profile(v_pid, date_trunc('week', CURRENT_DATE)::date, CURRENT_DATE);
  v_rank := public._rep_rank_from_xp(v_xp_90);

  v_breakdown := jsonb_build_object(
    'sales_xp', (
      SELECT coalesce(floor(sum(inv.total_amount) / 100.0)::int, 0)
      FROM public.invoices inv
      WHERE inv.deleted_at IS NULL
        AND inv.invoice_date >= CURRENT_DATE - 90
        AND (inv.created_by = v_pid OR inv.collected_by = v_pid)
    ),
    'aged_invoice_xp', (
      SELECT coalesce(count(DISTINCT ip.id) * 50, 0)
      FROM public.invoice_payments ip
      JOIN public.invoice_payment_lines ipl ON ipl.payment_id = ip.id
      JOIN public.invoices inv ON inv.id = ipl.invoice_id AND inv.deleted_at IS NULL
      WHERE ip.status = 'confirmed'
        AND ip.payment_date >= CURRENT_DATE - 90
        AND ip.collected_by = v_pid
        AND (ip.payment_date - inv.invoice_date) > 30
    ),
    'cold_chain_xp', (
      SELECT coalesce(count(*) * 100, 0)
      FROM public.dispatch_manifests dm
      WHERE dm.driver_profile_id = v_pid
        AND dm.status = 'completed'
        AND dm.completed_at >= CURRENT_DATE - 90
        AND EXISTS (
          SELECT 1 FROM public.manifest_stops ms
          WHERE ms.manifest_id = dm.id
            AND public.sales_document_requires_cold_chain(ms.sales_document_id)
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.manifest_stops ms
          WHERE ms.manifest_id = dm.id
            AND public.sales_document_requires_cold_chain(ms.sales_document_id)
            AND (
              ms.status <> 'delivered'
              OR ms.delivery_temp_celsius IS NULL
              OR ms.delivery_temp_celsius < 2
              OR ms.delivery_temp_celsius > 8
            )
        )
    )
  );

  RETURN jsonb_build_object(
    'profile_id', v_pid,
    'total_xp', v_xp_90,
    'week_xp', v_xp_week,
    'rank', v_rank,
    'xp_breakdown', v_breakdown
  ) || v_rank;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_rep_leaderboard(p_period text DEFAULT 'week')
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_from date;
  v_to date := CURRENT_DATE;
  v_rows jsonb;
BEGIN
  v_from := CASE lower(trim(coalesce(p_period, 'week')))
    WHEN 'month' THEN date_trunc('month', CURRENT_DATE)::date
    WHEN 'all' THEN CURRENT_DATE - 3650
    ELSE date_trunc('week', CURRENT_DATE)::date
  END;

  SELECT coalesce(jsonb_agg(row_to_json(r)::jsonb ORDER BY r.total_xp DESC, r.full_name), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      p.id AS profile_id,
      p.full_name,
      p.app_role::text AS app_role,
      public._rep_xp_for_profile(p.id, v_from, v_to) AS total_xp,
      (public._rep_rank_from_xp(public._rep_xp_for_profile(p.id, CURRENT_DATE - 90, v_to))->>'rank_name') AS rank_name,
      rank() OVER (
        ORDER BY public._rep_xp_for_profile(p.id, v_from, v_to) DESC, p.full_name
      ) AS leaderboard_rank
    FROM public.profiles p
    WHERE p.app_role IN (
      'sales_representative', 'marketing_representative', 'wholesale_manager'
    )
  ) r
  WHERE r.total_xp > 0;

  RETURN jsonb_build_object(
    'period', lower(trim(coalesce(p_period, 'week'))),
    'from_date', v_from,
    'to_date', v_to,
    'leaders', v_rows
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_rep_weekly_top3()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_week_start date := date_trunc('week', CURRENT_DATE)::date;
  v_rows jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.total_xp DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      p.id AS profile_id,
      p.full_name,
      public._rep_xp_for_profile(p.id, v_week_start, CURRENT_DATE) AS total_xp,
      (public._rep_rank_from_xp(
        public._rep_xp_for_profile(p.id, CURRENT_DATE - 90, CURRENT_DATE)
      ))->>'rank_name' AS rank_name
    FROM public.profiles p
    WHERE p.app_role IN (
      'sales_representative', 'marketing_representative', 'wholesale_manager'
    )
    ORDER BY public._rep_xp_for_profile(p.id, v_week_start, CURRENT_DATE) DESC
    LIMIT 3
  ) t
  WHERE t.total_xp > 0;

  RETURN v_rows;
END;
$$;

-- ── 4. POS smart-boost SKUs (inventory to move) ───────────────────────────────
CREATE OR REPLACE FUNCTION public.get_pos_smart_boost_skus()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sku_id', (r->>'sku_id')::uuid,
        'brand_name', r->>'brand_name',
        'boost_reason', r->>'recommendation_type',
        'suggested_adjustment_pct', (r->>'suggested_adjustment_pct')::numeric
      )
    ),
    '[]'::jsonb
  )
  FROM jsonb_array_elements(
    (public.get_ai_price_recommendations(200)->'recommendations')
  ) r
  WHERE r->>'recommendation_type' IN ('promotional_discount', 'risk_adjusted');
$$;

-- ── 5. Profit leakage (sold below replacement / restock cost) ─────────────────
CREATE OR REPLACE FUNCTION public.get_profit_leakage_alerts(p_limit int DEFAULT 20)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows jsonb;
BEGIN
  WITH replacement_cost AS (
    SELECT DISTINCT ON (b.sku_id)
      b.sku_id,
      coalesce(nullif(b.landed_cost_unit, 0), 0) AS restock_cost
    FROM public.stock_batches b
    WHERE coalesce(b.status, 'available') = 'available'
      AND b.units_on_hand_lsu > 0
    ORDER BY b.sku_id, b.expiry_date ASC NULLS LAST, b.received_at ASC NULLS LAST
  ),
  recent_sales AS (
    SELECT
      li.sku_id,
      round(avg(li.unit_price), 4) AS avg_sell_price,
      sum(li.quantity) AS qty_sold,
      count(DISTINCT inv.id) AS invoice_count
    FROM public.invoice_line_items li
    JOIN public.invoices inv ON inv.id = li.invoice_id AND inv.deleted_at IS NULL
    WHERE inv.invoice_date >= CURRENT_DATE - 30
      AND li.unit_price > 0
    GROUP BY li.sku_id
  )
  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.leakage_usd DESC), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT
      p.id AS sku_id,
      p.brand_name,
      rs.avg_sell_price,
      rc.restock_cost,
      round(rc.restock_cost - rs.avg_sell_price, 4) AS leakage_per_unit,
      round((rc.restock_cost - rs.avg_sell_price) * rs.qty_sold, 2) AS leakage_usd,
      rs.qty_sold,
      rs.invoice_count,
      round(((rc.restock_cost - rs.avg_sell_price) / nullif(rc.restock_cost, 0)) * 100, 1) AS margin_gap_pct
    FROM recent_sales rs
    JOIN replacement_cost rc ON rc.sku_id = rs.sku_id
    JOIN public.products p ON p.id = rs.sku_id
    WHERE rc.restock_cost > 0
      AND rs.avg_sell_price < rc.restock_cost * 1.02
    ORDER BY (rc.restock_cost - rs.avg_sell_price) * rs.qty_sold DESC
    LIMIT greatest(p_limit, 1)
  ) x;

  RETURN jsonb_build_object('alerts', v_rows, 'as_of', now());
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_ai_price_recommendations(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_rep_xp_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_rep_leaderboard(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_rep_weekly_top3() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_pos_smart_boost_skus() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_profit_leakage_alerts(int) TO authenticated;
