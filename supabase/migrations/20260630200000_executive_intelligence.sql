-- Executive intelligence: gross margin by ATC, stock variance leakage, smart procurement.

-- ── 1. Gross margin heatmap (ATC level-1 therapeutic group) ─────────────────
CREATE OR REPLACE FUNCTION public.get_gross_margin_by_atc(p_months int DEFAULT 12)
RETURNS TABLE (
  atc_group_code text,
  atc_group_label text,
  total_sales numeric,
  total_landed_cost numeric,
  gross_margin_pct numeric,
  line_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH line_costs AS (
    SELECT
      li.id AS line_id,
      li.line_total AS sales,
      coalesce(
        (
          SELECT sum(
            isa.quantity * coalesce(
              nullif(d.landed_cost_per_lsu_snapshot, 0),
              nullif(d.landed_cost_per_lsu_after_carry, 0),
              nullif(b.landed_cost_unit, 0),
              0
            )
          )
          FROM public.invoice_stock_allocations isa
          JOIN public.stock_batches b
            ON b.id = isa.batch_id
            OR b.batch_id = isa.batch_id
          LEFT JOIN public.inventory_debulking_ledger d
            ON d.invoice_stock_allocation_id = isa.id
          WHERE isa.invoice_line_id = li.id
        ),
        li.quantity * coalesce(
          (
            SELECT avg(nullif(b2.landed_cost_unit, 0))
            FROM public.stock_batches b2
            WHERE b2.sku_id = li.sku_id
          ),
          0
        )
      ) AS landed_cost,
      upper(left(trim(coalesce(p.atc_code, '')), 1)) AS atc_letter
    FROM public.invoice_line_items li
    JOIN public.invoices inv ON inv.id = li.invoice_id
    JOIN public.products p ON p.id = li.sku_id
    WHERE inv.deleted_at IS NULL
      AND inv.invoice_date >= (CURRENT_DATE - make_interval(months => greatest(p_months, 1)))
  ),
  grouped AS (
    SELECT
      CASE
        WHEN atc_letter = '' OR atc_letter !~ '^[A-Z]$' THEN '?'
        ELSE atc_letter
      END AS grp,
      sum(sales) AS total_sales,
      sum(landed_cost) AS total_landed_cost,
      count(*) AS line_count
    FROM line_costs
    GROUP BY 1
  )
  SELECT
    g.grp AS atc_group_code,
    CASE g.grp
      WHEN 'A' THEN 'Alimentary & metabolism'
      WHEN 'B' THEN 'Blood & blood-forming'
      WHEN 'C' THEN 'Cardiovascular'
      WHEN 'D' THEN 'Dermatologicals'
      WHEN 'G' THEN 'Genito-urinary & hormones'
      WHEN 'H' THEN 'Systemic hormonal (excl. sex)'
      WHEN 'J' THEN 'Anti-infectives (antibiotics)'
      WHEN 'L' THEN 'Antineoplastic & immunomodulating'
      WHEN 'M' THEN 'Musculo-skeletal'
      WHEN 'N' THEN 'Nervous system'
      WHEN 'P' THEN 'Antiparasitic (incl. anti-malarials)'
      WHEN 'R' THEN 'Respiratory'
      WHEN 'S' THEN 'Sensory organs'
      WHEN 'V' THEN 'Various'
      ELSE 'Uncoded / other'
    END AS atc_group_label,
    round(g.total_sales, 2) AS total_sales,
    round(g.total_landed_cost, 2) AS total_landed_cost,
    CASE
      WHEN g.total_sales > 0 THEN round(((g.total_sales - g.total_landed_cost) / g.total_sales) * 100, 2)
      ELSE 0
    END AS gross_margin_pct,
    g.line_count
  FROM grouped g
  ORDER BY gross_margin_pct DESC NULLS LAST, total_sales DESC;
$$;

GRANT EXECUTE ON FUNCTION public.get_gross_margin_by_atc(int) TO authenticated;

-- ── 2. Leakage & variance (top SKUs + monthly trend) ─────────────────────────
CREATE OR REPLACE FUNCTION public.get_stock_variance_leakage(p_top_n int DEFAULT 5)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_top jsonb;
  v_trend jsonb;
BEGIN
  SELECT coalesce(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.rank), '[]'::jsonb)
  INTO v_top
  FROM (
    SELECT
      row_number() OVER (ORDER BY sum(abs(l.variance_qty_lsu)) DESC) AS rank,
      l.sku_id,
      p.brand_name,
      p.atc_code,
      round(sum(l.system_qty_lsu), 2) AS total_system_lsu,
      round(sum(l.counted_qty_lsu), 2) AS total_counted_lsu,
      round(sum(l.variance_qty_lsu), 2) AS net_variance_lsu,
      round(sum(abs(l.variance_qty_lsu)), 2) AS abs_discrepancy_lsu,
      count(DISTINCT t.id) AS stock_take_count,
      max(t.posted_at) AS last_posted_at
    FROM public.physical_stock_take_lines l
    JOIN public.physical_stock_takes t ON t.id = l.stock_take_id AND t.status = 'posted'
    JOIN public.products p ON p.id = l.sku_id
  GROUP BY l.sku_id, p.brand_name, p.atc_code
  ORDER BY sum(abs(l.variance_qty_lsu)) DESC
  LIMIT greatest(p_top_n, 1)
  ) t;

  SELECT coalesce(jsonb_agg(row_to_json(m)::jsonb ORDER BY m.month_start), '[]'::jsonb)
  INTO v_trend
  FROM (
    SELECT
      date_trunc('month', t.posted_at)::date AS month_start,
      round(sum(abs(l.variance_qty_lsu)), 2) AS total_abs_variance_lsu,
      round(sum(l.system_qty_lsu), 2) AS total_system_lsu,
      round(sum(l.counted_qty_lsu), 2) AS total_counted_lsu,
      count(DISTINCT l.sku_id) AS skus_counted
    FROM public.physical_stock_take_lines l
    JOIN public.physical_stock_takes t ON t.id = l.stock_take_id AND t.status = 'posted'
    WHERE t.posted_at IS NOT NULL
      AND t.posted_at >= (CURRENT_DATE - interval '12 months')
    GROUP BY 1
  ) m;

  RETURN jsonb_build_object('top_skus', v_top, 'monthly_trend', v_trend);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_stock_variance_leakage(int) TO authenticated;

-- ── 3. Smart Buy suggestions ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_smart_buy_suggestions()
RETURNS TABLE (
  sku_id uuid,
  brand_name text,
  on_hand_lsu numeric,
  min_qty_lsu numeric,
  qty_last_30d numeric,
  qty_prev_30d numeric,
  velocity_trend_pct numeric,
  suggested_purchase_lsu numeric,
  daily_velocity_lsu numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH on_hand AS (
    SELECT
      b.sku_id,
      coalesce(sum(b.units_on_hand_lsu) FILTER (WHERE coalesce(b.status, 'available') = 'available'), 0) AS on_hand_lsu
    FROM public.stock_batches b
    GROUP BY b.sku_id
  ),
  velocity AS (
    SELECT
      li.sku_id,
      coalesce(sum(li.quantity) FILTER (
        WHERE inv.invoice_date >= CURRENT_DATE - 30
      ), 0) AS qty_last_30d,
      coalesce(sum(li.quantity) FILTER (
        WHERE inv.invoice_date >= CURRENT_DATE - 60
          AND inv.invoice_date < CURRENT_DATE - 30
      ), 0) AS qty_prev_30d
    FROM public.invoice_line_items li
    JOIN public.invoices inv ON inv.id = li.invoice_id AND inv.deleted_at IS NULL
    GROUP BY li.sku_id
  )
  SELECT
    rl.sku_id,
    p.brand_name,
    coalesce(oh.on_hand_lsu, 0) AS on_hand_lsu,
    rl.min_qty_lsu,
    coalesce(v.qty_last_30d, 0) AS qty_last_30d,
    coalesce(v.qty_prev_30d, 0) AS qty_prev_30d,
    CASE
      WHEN coalesce(v.qty_prev_30d, 0) > 0 THEN round(
        ((coalesce(v.qty_last_30d, 0) - v.qty_prev_30d) / v.qty_prev_30d) * 100, 1
      )
      WHEN coalesce(v.qty_last_30d, 0) > 0 THEN 100
      ELSE 0
    END AS velocity_trend_pct,
    greatest(
      round((coalesce(v.qty_last_30d, 0) / 30.0) * 60 - coalesce(oh.on_hand_lsu, 0), 0),
      rl.reorder_qty_lsu,
      rl.min_qty_lsu - coalesce(oh.on_hand_lsu, 0)
    ) AS suggested_purchase_lsu,
    round(coalesce(v.qty_last_30d, 0) / 30.0, 2) AS daily_velocity_lsu
  FROM public.sku_reorder_levels rl
  JOIN public.products p ON p.id = rl.sku_id
  LEFT JOIN on_hand oh ON oh.sku_id = rl.sku_id
  LEFT JOIN velocity v ON v.sku_id = rl.sku_id
  WHERE coalesce(oh.on_hand_lsu, 0) <= rl.min_qty_lsu
    AND coalesce(v.qty_last_30d, 0) > coalesce(v.qty_prev_30d, 0)
  ORDER BY velocity_trend_pct DESC, suggested_purchase_lsu DESC, p.brand_name;
$$;

GRANT EXECUTE ON FUNCTION public.get_smart_buy_suggestions() TO authenticated;
