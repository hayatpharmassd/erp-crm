-- Seed data for wholesale dashboard overview + demo inventory (idempotent).

-- Default warehouse bins
INSERT INTO public.warehouse_bins (code, zone, aisle, shelf, notes)
VALUES
  ('A-01-01', 'A', '01', '01', 'Main wholesale — fast movers'),
  ('A-01-02', 'A', '01', '02', 'Cold-adjacent'),
  ('B-02-01', 'B', '02', '01', 'Bulk cartons'),
  ('C-03-01', 'C', '03', '01', 'Slow / overflow')
ON CONFLICT (code) DO NOTHING;

-- Reorder levels for active SKUs (mix of healthy vs stock-out risk)
INSERT INTO public.sku_reorder_levels (sku_id, min_qty_lsu, reorder_qty_lsu, lead_time_days)
SELECT
  p.id,
  CASE (row_number() OVER (ORDER BY p.brand_name))::int % 5
    WHEN 0 THEN 800
    WHEN 1 THEN 400
    WHEN 2 THEN 1200
    ELSE 600
  END,
  2500,
  7
FROM public.products p
WHERE p.deleted_at IS NULL
ON CONFLICT (sku_id) DO UPDATE SET
  min_qty_lsu = EXCLUDED.min_qty_lsu,
  reorder_qty_lsu = EXCLUDED.reorder_qty_lsu,
  updated_at = now();

-- Stock batches: ~70% of SKUs above min, ~30% deliberately below (stock-out risks)
INSERT INTO public.stock_batches (
  sku_id, batch_number, expiry_date, received_at, units_on_hand_lsu, bin_id, status
)
SELECT
  rl.sku_id,
  'SEED-' || substr(rl.sku_id::text, 1, 8),
  CURRENT_DATE + ((((row_number() OVER ())::int % 18) + 6) * 30) * INTERVAL '1 day',
  CURRENT_DATE - (((row_number() OVER ())::int % 90) * INTERVAL '1 day'),
  CASE
    WHEN (row_number() OVER (ORDER BY rl.sku_id))::int % 10 < 3
      THEN rl.min_qty_lsu * 0.35
    ELSE rl.min_qty_lsu * 2.5
  END,
  (SELECT id FROM public.warehouse_bins WHERE code = 'A-01-01' LIMIT 1),
  'available'
FROM public.sku_reorder_levels rl
WHERE NOT EXISTS (
  SELECT 1 FROM public.stock_batches sb
  WHERE sb.sku_id = rl.sku_id
    AND sb.batch_number = 'SEED-' || substr(rl.sku_id::text, 1, 8)
);

-- Daily collection targets for field-facing reps (today)
INSERT INTO public.rep_daily_collection_targets (rep_profile_id, target_date, target_usd, target_ssp, notes)
SELECT
  p.id,
  CURRENT_DATE,
  CASE p.app_role
    WHEN 'wholesale_manager' THEN 12000
    WHEN 'sales_representative' THEN 8500
    WHEN 'marketing_representative' THEN 6000
    ELSE 4000
  END,
  CASE p.app_role
    WHEN 'wholesale_manager' THEN 82800000
    WHEN 'sales_representative' THEN 58650000
    ELSE 27600000
  END,
  'Seeded daily collection target'
FROM public.profiles p
WHERE p.status = 'active'
  AND p.app_role IN (
    'sales_representative',
    'marketing_representative',
    'wholesale_manager',
    'cashier'
  )
ON CONFLICT (rep_profile_id, target_date) DO UPDATE SET
  target_usd = EXCLUDED.target_usd,
  target_ssp = EXCLUDED.target_ssp;

-- Sample discount rules
INSERT INTO public.discount_rules (name, rule_type, min_qty_lsu, discount_percent, buy_qty_lsu, bonus_qty_lsu, is_active)
SELECT v.name, v.rule_type::public.discount_rule_type, v.min_qty, v.pct, v.buy, v.bonus, true
FROM (VALUES
  ('Bulk 5% — 100+ LSU', 'bulk_percent', 100::numeric, 5::numeric, NULL::numeric, NULL::numeric),
  ('Bulk 10% — 500+ LSU', 'bulk_percent', 500::numeric, 10::numeric, NULL::numeric, NULL::numeric),
  ('Buy 100 Get 10 LSU', 'bonus_units', NULL::numeric, NULL::numeric, 100::numeric, 10::numeric)
) AS v(name, rule_type, min_qty, pct, buy, bonus)
WHERE NOT EXISTS (SELECT 1 FROM public.discount_rules dr WHERE dr.name = v.name);
