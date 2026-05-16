-- =============================================================
-- GS1 / pharma: LSU (base-unit) inventory, UOM matrix, clinical
-- metadata, debulking ledger, seasonal velocity, cold-chain routes.
-- Keeps stock_batches, triple_entry, landed_cost tables; extends logic.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Products: GS1 clinical + LSU label
-- ----------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS base_unit_label text,
  ADD COLUMN IF NOT EXISTS atc_code text,
  ADD COLUMN IF NOT EXISTS active_ingredients text,
  ADD COLUMN IF NOT EXISTS dosage_form text
    CHECK (
      dosage_form IS NULL OR dosage_form IN (
        'tablet','capsule','syrup','suspension','oral_liquid','elixir',
        'injection_iv','drops','cream','ointment','other'
      )
    ),
  ADD COLUMN IF NOT EXISTS storage_condition text
    CHECK (
      storage_condition IS NULL OR storage_condition IN (
        'ambient','cold_chain','controlled'
      )
    );

COMMENT ON COLUMN public.products.base_unit_label IS
  'Human label for Lowest Saleable Unit (LSU): tablet, ml, vial, etc.';
COMMENT ON COLUMN public.products.storage_condition IS
  'Fulfillment/quarantine linkage — drives cold-chain route compliance.';

CREATE INDEX IF NOT EXISTS idx_products_storage_condition ON public.products (storage_condition);

-- ----------------------------------------------------------------
-- 2. UOM matrix (multi-tier packaging → LSU per package row)
--    tier_rank: 1 = LSU (exactly lsu_per_package = 1), higher tiers = outer packs.
-- ----------------------------------------------------------------
CREATE TABLE public.unit_conversion_matrix (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id             uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  tier_rank          smallint NOT NULL CHECK (tier_rank >= 1),
  uom_code           text NOT NULL,
  display_label      text NOT NULL,
  lsu_per_package    numeric(18, 8) NOT NULL CHECK (lsu_per_package > 0),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sku_id, uom_code),
  UNIQUE (sku_id, tier_rank)
);

COMMENT ON TABLE public.unit_conversion_matrix IS
  'Per-SKU tiers: LSU tier_rank=1 lsu_per_package=1; outer packs multiply LSU per one sell unit.';
CREATE INDEX idx_uom_matrix_sku_rank ON public.unit_conversion_matrix (sku_id, tier_rank);

CREATE TRIGGER trg_uom_matrix_updated_at
  BEFORE UPDATE ON public.unit_conversion_matrix
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.unit_conversion_matrix ENABLE ROW LEVEL SECURITY;

CREATE POLICY "uom_matrix_admin_ceo" ON public.unit_conversion_matrix
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','ceo'))
  WITH CHECK (public.get_app_role() IN ('admin','ceo'));

CREATE POLICY "uom_matrix_fin_select" ON public.unit_conversion_matrix
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','wholesale_manager','ceo','admin'
  ));

-- ----------------------------------------------------------------
-- 3. stock_batches: GS1 identifiers + route risk columns
--    Quantities remain LSU (existing total_units / units_remaining).
-- ----------------------------------------------------------------
ALTER TABLE public.stock_batches
  ADD COLUMN IF NOT EXISTS gtin text,
  ADD COLUMN IF NOT EXISTS serial_number text,
  ADD COLUMN IF NOT EXISTS cold_chain_route_risk text
    CHECK (cold_chain_route_risk IS NULL OR cold_chain_route_risk IN ('MISSING_FRIDGE_LOG'));

COMMENT ON COLUMN public.stock_batches.gtin IS 'GS1 GTIN — batch / saleable trade item.';
COMMENT ON COLUMN public.stock_batches.serial_number IS 'High-value serialization / pedigree where applicable.';
COMMENT ON COLUMN public.stock_batches.cold_chain_route_risk IS 'Set when assigned cold-chain route misses recent fridge logs.';

-- Extend quarantine for automated cold-chain hold
ALTER TABLE public.stock_batches DROP CONSTRAINT IF EXISTS stock_batches_quarantine_status_check;
ALTER TABLE public.stock_batches ADD CONSTRAINT stock_batches_quarantine_status_check
  CHECK (quarantine_status IN (
    'active','quarantine','released','blocked','cold_chain_hold'
  ));

CREATE INDEX IF NOT EXISTS idx_stock_batches_gtin ON public.stock_batches (gtin) WHERE gtin IS NOT NULL;

-- ----------------------------------------------------------------
-- 4. Invoice lines: LSU quantity + optional sell packaging code
-- ----------------------------------------------------------------
ALTER TABLE public.invoice_line_items
  ADD COLUMN IF NOT EXISTS sell_uom_code text;

COMMENT ON COLUMN public.invoice_line_items.quantity IS
  'Quantity in Lowest Saleable Units (LSU) — aligns with batch units_remaining.';
COMMENT ON COLUMN public.invoice_line_items.sell_uom_code IS
  'Optional declared sell tier (matches unit_conversion_matrix.uom_code); drives debulk ledger rows.';

-- ----------------------------------------------------------------
-- 5. Logistics: routes, fridge logs, batch assignments
-- ----------------------------------------------------------------
CREATE TABLE public.delivery_routes (
  id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                            text NOT NULL UNIQUE,
  name                            text NOT NULL,
  requires_refrigeration_logging    boolean NOT NULL DEFAULT false,
  notes                           text,
  created_at                      timestamptz NOT NULL DEFAULT now(),
  updated_at                      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.delivery_routes.requires_refrigeration_logging IS
  'When true and batch has cold-chain SKU, refrigeration logs expected on assignment.';

CREATE TRIGGER trg_delivery_routes_updated_at
  BEFORE UPDATE ON public.delivery_routes
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.delivery_routes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "delivery_routes_wm_fin_read" ON public.delivery_routes
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo','admin','operations_manager'
  ));

CREATE POLICY "delivery_routes_admin_write" ON public.delivery_routes
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','ceo'))
  WITH CHECK (public.get_app_role() IN ('admin','ceo'));



CREATE TABLE public.route_refrigeration_logs (
  id                           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id                     uuid NOT NULL REFERENCES public.delivery_routes(id) ON DELETE CASCADE,
  log_date                     date NOT NULL DEFAULT CURRENT_DATE,
  temperature_chain_compliant boolean NOT NULL DEFAULT true,
  notes                        text,
  logged_by                    uuid REFERENCES public.profiles(id),
  logged_at                    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (route_id, log_date)
);

ALTER TABLE public.route_refrigeration_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "route_fridge_wm_fin_read" ON public.route_refrigeration_logs
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo','admin','operations_manager'
  ));

CREATE POLICY "route_fridge_writes" ON public.route_refrigeration_logs
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('wholesale_manager','accounting_assistant','admin','ceo','operations_manager'))
  WITH CHECK (public.get_app_role() IN ('wholesale_manager','accounting_assistant','admin','ceo','operations_manager'));


CREATE TABLE public.inventory_route_assignments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id      uuid NOT NULL REFERENCES public.stock_batches(batch_id) ON DELETE CASCADE,
  route_id      uuid NOT NULL REFERENCES public.delivery_routes(id) ON DELETE CASCADE,
  assigned_at   timestamptz NOT NULL DEFAULT now(),
  released_at   timestamptz,
  UNIQUE (batch_id)
);

COMMENT ON TABLE public.inventory_route_assignments IS
  'One active outbound route per batch; cold-chain SKU + cold route → fridge log SLA.';

CREATE INDEX idx_inventory_route_assign_route ON public.inventory_route_assignments (route_id);

ALTER TABLE public.inventory_route_assignments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "inv_route_wm_fin_read" ON public.inventory_route_assignments
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo','admin','operations_manager'
  ));

CREATE POLICY "inv_route_writes" ON public.inventory_route_assignments
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('wholesale_manager','accounting_assistant','admin','ceo'))
  WITH CHECK (public.get_app_role() IN ('wholesale_manager','accounting_assistant','admin','ceo'));

-- ----------------------------------------------------------------
-- 6. UOM leakage: cycle-count lines vs system LSU snapshot
-- ----------------------------------------------------------------
CREATE TABLE public.inventory_cycle_count_lines (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id                    uuid NOT NULL REFERENCES public.stock_batches(batch_id) ON DELETE CASCADE,
  system_units_snapshot_lsu    numeric(18, 8) NOT NULL,
  physical_units_counted_lsu   numeric(18, 8) NOT NULL,
  variance_base_units         numeric(18, 8) GENERATED ALWAYS AS (
    physical_units_counted_lsu - system_units_snapshot_lsu
  ) STORED,
  counted_at                  timestamptz NOT NULL DEFAULT now(),
  counted_by                  uuid REFERENCES public.profiles(id),
  resolved_ack                boolean NOT NULL DEFAULT false
);

COMMENT ON TABLE public.inventory_cycle_count_lines IS
  'Unresolved variance vs LSU book triggers UOM leakage admin alerts.';

ALTER TABLE public.inventory_cycle_count_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cycle_count_roles_read" ON public.inventory_cycle_count_lines
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','admin','wholesale_manager'
  ));

CREATE POLICY "cycle_count_writes" ON public.inventory_cycle_count_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('accounting_assistant','admin','ceo'))
  WITH CHECK (public.get_app_role() IN ('accounting_assistant','admin','ceo'));

-- ----------------------------------------------------------------
-- 7. De-bulking ledger (per invoice allocation)
-- ----------------------------------------------------------------
CREATE TABLE public.inventory_debulking_ledger (
  id                                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_stock_allocation_id           uuid NOT NULL REFERENCES public.invoice_stock_allocations(id) ON DELETE CASCADE,
  batch_id                            uuid NOT NULL REFERENCES public.stock_batches(batch_id),
  sku_id                              uuid NOT NULL REFERENCES public.products(id),
  sell_uom_code                       text NOT NULL,
  lsu_per_sell_package                numeric(18, 8) NOT NULL CHECK (lsu_per_sell_package > 0),
  base_units_allocated                numeric(18, 8) NOT NULL CHECK (base_units_allocated > 0),
  implied_sell_packages               numeric(18, 8) NOT NULL CHECK (implied_sell_packages > 0),
  landed_cost_pool_before           numeric(18, 10) NOT NULL DEFAULT 0,
  landed_cost_per_lsu_snapshot      numeric(18, 10) NOT NULL DEFAULT 0,
  landed_cost_pool_after_residual   numeric(18, 10) NOT NULL DEFAULT 0,
  landed_cost_per_lsu_after_carry   numeric(18, 10) NOT NULL DEFAULT 0,
  created_at                         timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.inventory_debulking_ledger IS
  'Audit log when LSU stock is invoiced via an outer-package UOM; landed cost pooled per LSU and carried forward.';
CREATE INDEX idx_debulk_batch ON public.inventory_debulking_ledger (batch_id);

ALTER TABLE public.inventory_debulking_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY "debulk_read_roles" ON public.inventory_debulking_ledger
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','wholesale_manager','admin'
  ));

CREATE POLICY "debulk_service_write_definer_only" ON public.inventory_debulking_ledger
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

-- ----------------------------------------------------------------
-- 8. Seasonal velocity multiplier by dosage_form + rainy season
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seasonal_velocity_multiplier(
  p_ref_date date,
  p_dosage_form text
) RETURNS numeric
  LANGUAGE sql
  STABLE
  SET search_path = public
AS $$
  SELECT CASE
    WHEN trim(lower(coalesce(p_dosage_form, ''))) IN (
      'syrup','suspension','oral_liquid','elixir','drops'
    )
      AND extract(month FROM p_ref_date)::int BETWEEN 5 AND 10
      THEN 1.35::numeric
    WHEN trim(lower(coalesce(p_dosage_form, ''))) IN (
      'tablet','capsule','cream','ointment'
    )
      AND extract(month FROM p_ref_date)::int BETWEEN 6 AND 8
      THEN 1.05::numeric
    ELSE 1::numeric
  END;
$$;

-- ----------------------------------------------------------------
-- 9. Cold-chain route compliance refresh
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_cold_chain_route_compliance()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_updates integer := 0;
BEGIN
  WITH eval AS (
    SELECT
      sb.batch_id,
      p.storage_condition,
      sb.quarantine_status AS current_q,
      CASE
        WHEN p.storage_condition = 'cold_chain'
             AND ir.route_id IS NOT NULL
             AND dr.requires_refrigeration_logging IS TRUE
             AND NOT EXISTS (
               SELECT 1
                 FROM public.route_refrigeration_logs rr
                WHERE rr.route_id = ir.route_id
                  AND rr.temperature_chain_compliant IS TRUE
                  AND rr.log_date >= (CURRENT_DATE - interval '72 hours')
             )
          THEN 'MISSING_FRIDGE_LOG'::text
        ELSE NULL::text
      END AS route_risk
      FROM public.stock_batches sb
      JOIN public.products p ON p.id = sb.sku_id
      LEFT JOIN public.inventory_route_assignments ir
        ON ir.batch_id = sb.batch_id AND ir.released_at IS NULL
      LEFT JOIN public.delivery_routes dr ON dr.id = ir.route_id
  ),
  next_state AS (
    SELECT
      e.batch_id,
      e.route_risk,
      CASE
        WHEN e.route_risk IS NOT NULL
             AND e.storage_condition = 'cold_chain'
             AND e.current_q = 'active'
          THEN 'cold_chain_hold'::text
        WHEN e.route_risk IS NULL
             AND e.storage_condition = 'cold_chain'
             AND e.current_q = 'cold_chain_hold'
          THEN 'active'::text
        ELSE e.current_q::text
      END AS new_quarantine
    FROM eval e
  )
  UPDATE public.stock_batches sb
     SET cold_chain_route_risk = n.route_risk,
         quarantine_status = n.new_quarantine,
         updated_at = now()
    FROM next_state n
   WHERE n.batch_id = sb.batch_id
     AND (
       sb.cold_chain_route_risk IS DISTINCT FROM n.route_risk OR
       sb.quarantine_status::text IS DISTINCT FROM n.new_quarantine
     );

  GET DIAGNOSTICS v_updates = ROW_COUNT;
  RETURN v_updates;
END;
$$;


CREATE OR REPLACE FUNCTION public.touch_cold_chain_route_compliance()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  PERFORM public.refresh_cold_chain_route_compliance();
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_route_touch_cold ON public.inventory_route_assignments;
CREATE TRIGGER trg_assign_route_touch_cold
  AFTER INSERT OR UPDATE OR DELETE ON public.inventory_route_assignments
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_cold_chain_route_compliance();

DROP TRIGGER IF EXISTS trg_fridge_route_touch_cold ON public.route_refrigeration_logs;
CREATE TRIGGER trg_fridge_route_touch_cold
  AFTER INSERT OR UPDATE OR DELETE ON public.route_refrigeration_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_cold_chain_route_compliance();

SELECT public.refresh_cold_chain_route_compliance();

-- ----------------------------------------------------------------
-- 10. FEFO allocation + proportional landed LSU carry-over + debulk
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.allocate_invoice_inventory_fefo(p_invoice_line_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_line           record;
  v_need           numeric;
  v_batch          record;
  v_take           numeric;
  v_role           public.app_role;
  v_alloc_id       uuid;
  v_urb            numeric;
  v_lc_before      numeric;
  v_urb_after      numeric;
  v_pool_before    numeric;
  v_pool_residual  numeric;
  v_lsu_per_pack   numeric;
  v_trim_uom       text;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN (
       'accounting_assistant','admin','wholesale_manager')
  THEN
    RAISE EXCEPTION 'Permission denied: cannot allocate inventory';
  END IF;

  SELECT * INTO STRICT v_line
    FROM public.invoice_line_items
   WHERE id = p_invoice_line_id;

  IF v_line.fefo_allocated THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.invoice_stock_allocations WHERE invoice_line_id = p_invoice_line_id
  ) THEN
    UPDATE public.invoice_line_items SET fefo_allocated = true WHERE id = p_invoice_line_id;
    RETURN;
  END IF;

  v_need := v_line.quantity;

  IF v_need <= 0 THEN
    RAISE EXCEPTION 'Line quantity must be positive';
  END IF;

  SELECT NULLIF(trim(v_line.sell_uom_code), '') INTO v_trim_uom;

  FOR v_batch IN
    SELECT batch_id
      FROM public.stock_batches
     WHERE sku_id = v_line.sku_id
       AND quarantine_status = 'active'
       AND units_remaining > 0
       AND expiry_date > CURRENT_DATE
     ORDER BY expiry_date ASC, batch_id ASC
     FOR UPDATE
  LOOP
    EXIT WHEN v_need <= 0;

    SELECT sb.units_remaining, sb.landed_cost_unit
      INTO v_urb, v_lc_before
      FROM public.stock_batches sb
     WHERE sb.batch_id = v_batch.batch_id
     FOR UPDATE;

    v_take := LEAST(v_need, v_urb);

    IF v_take <= 0 THEN
      CONTINUE;
    END IF;

    v_pool_before := round(v_urb * COALESCE(v_lc_before, 0), 10);
    v_urb_after := v_urb - v_take;
    v_pool_residual := round(GREATEST(v_urb_after, 0) * COALESCE(v_lc_before, 0), 10);

    UPDATE public.stock_batches
       SET units_remaining = units_remaining - v_take,
           updated_at      = now()
     WHERE batch_id = v_batch.batch_id;

    INSERT INTO public.invoice_stock_allocations (
      invoice_line_id, batch_id, quantity
    ) VALUES (
      p_invoice_line_id, v_batch.batch_id, v_take
    )
    RETURNING id INTO v_alloc_id;

    IF v_trim_uom IS NOT NULL THEN
      SELECT m.lsu_per_package
        INTO v_lsu_per_pack
        FROM public.unit_conversion_matrix m
       WHERE m.sku_id = v_line.sku_id
         AND lower(m.uom_code) = lower(v_trim_uom)
       LIMIT 1;

      IF v_lsu_per_pack IS NOT NULL AND v_lsu_per_pack > 1 THEN
        INSERT INTO public.inventory_debulking_ledger (
          invoice_stock_allocation_id,
          batch_id,
          sku_id,
          sell_uom_code,
          lsu_per_sell_package,
          base_units_allocated,
          implied_sell_packages,
          landed_cost_pool_before,
          landed_cost_per_lsu_snapshot,
          landed_cost_pool_after_residual,
          landed_cost_per_lsu_after_carry
        )
        VALUES (
          v_alloc_id,
          v_batch.batch_id,
          v_line.sku_id,
          v_trim_uom,
          v_lsu_per_pack,
          v_take,
          round(v_take / v_lsu_per_pack, 8),
          v_pool_before,
          COALESCE(v_lc_before, 0),
          v_pool_residual,
          COALESCE(v_lc_before, 0)
        );
      END IF;
    END IF;

    v_need := v_need - v_take;
  END LOOP;

  IF v_need > 0 THEN
    RAISE EXCEPTION 'Insufficient active stock before expiry for sku % — % units short.',
      v_line.sku_id, v_need;
  END IF;

  UPDATE public.invoice_line_items
     SET fefo_allocated = true
   WHERE id = p_invoice_line_id;
END;
$$;

-- ----------------------------------------------------------------
-- 11. Seasonal-adjusted velocity engine
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_inventory_velocity_engine()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_updated integer := 0;
  v_near_term_days constant integer := 90;
BEGIN
  WITH sku_velocity AS (
    SELECT ili.sku_id,
           (
             SUM(ili.quantity)::numeric / 30.0
           ) * public.seasonal_velocity_multiplier(
                 CURRENT_DATE,
                 max(p.dosage_form)
               ) AS units_per_day_adj
      FROM public.invoice_line_items ili
      JOIN public.invoices inv ON inv.id = ili.invoice_id
      JOIN public.products p ON p.id = ili.sku_id
     WHERE inv.invoice_date >= CURRENT_DATE - interval '30 days'
     GROUP BY ili.sku_id
  ),
  keyed AS (
    SELECT DISTINCT sb.sku_id FROM public.stock_batches sb
  ),
  mp AS (
    SELECT keyed.sku_id,
           sv.units_per_day_adj AS units_per_day
      FROM keyed
      LEFT JOIN sku_velocity sv ON sv.sku_id = keyed.sku_id
  )
  UPDATE public.stock_batches sb
     SET units_sold_per_day_roll30 = COALESCE(mp.units_per_day, 0),
         units_expiring_soon       = CASE
           WHEN sb.expiry_date <= CURRENT_DATE THEN 0
           WHEN sb.expiry_date <= CURRENT_DATE + v_near_term_days
             THEN LEAST(sb.units_remaining, sb.total_units)
           ELSE 0
         END,
         inventory_risk_flag     = CASE
           WHEN sb.quarantine_status IN ('quarantine','blocked') THEN NULL
           WHEN sb.expiry_date <= CURRENT_DATE THEN NULL
           WHEN sb.units_remaining <= 0 THEN NULL
           WHEN sb.units_remaining > COALESCE(mp.units_per_day, 0)
                * GREATEST((sb.expiry_date - CURRENT_DATE)::numeric, 0)
             THEN 'EXPIRED_LOSS_RISK'::text
           ELSE NULL
         END,
         updated_at = now()
    FROM mp
   WHERE mp.sku_id = sb.sku_id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

COMMENT ON FUNCTION public.refresh_inventory_velocity_engine() IS
  'Rolling 30d SKU velocity multiplied by dosage_form seasonal factor; expiry risk compares LSU remaining to adjusted daily clear.';

-- ----------------------------------------------------------------
-- 12. Admin smart alerts (+ UOM leakage + cold chain clinical)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_smart_alerts(
  p_rate_ssp_per_usd numeric DEFAULT NULL,
  p_refresh_velocity boolean DEFAULT false
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role public.app_role;
  v_rate numeric := COALESCE(
    NULLIF(p_rate_ssp_per_usd, 0),
    (SELECT rate FROM public.forex_rates ORDER BY effective_date DESC NULLS LAST LIMIT 1),
    1
  );
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN (
       'admin','ceo','accountant','accounting_assistant','auditor')
  THEN
    RAISE EXCEPTION 'Permission denied for smart alerts';
  END IF;

  IF COALESCE(p_refresh_velocity, false) THEN
    PERFORM public.refresh_inventory_velocity_engine();
    PERFORM public.refresh_cash_row_for_all_profiles();
    PERFORM public.refresh_cold_chain_route_compliance();
  END IF;

  RETURN jsonb_build_object(
    'expiry_loss_batches',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(t))
          FROM (
            SELECT sb.batch_id,
                   sb.sku_id,
                   p.brand_name AS sku_brand,
                   sb.expiry_date::text AS expiry_date,
                   sb.units_remaining,
                   sb.units_expiring_soon,
                   sb.units_sold_per_day_roll30,
                   sb.inventory_risk_flag,
                   p.base_unit_label
              FROM public.stock_batches sb
              LEFT JOIN public.products p ON p.id = sb.sku_id
             WHERE sb.inventory_risk_flag = 'EXPIRED_LOSS_RISK'
             ORDER BY sb.expiry_date ASC, sb.batch_id
             LIMIT 200
          ) t
      ), '[]'::jsonb),

    'unreconciled_cash_above_threshold_usd_equiv',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(c))
          FROM (
              SELECT cit.user_id,
                     pr.full_name,
                     pr.app_role::text,
                     cit.unreconciled_usd,
                     cit.unreconciled_ssp,
                     cit.unreconciled_cash_holdings
                FROM public.cash_in_custody_tracking cit
                JOIN public.profiles pr ON pr.id = cit.user_id
               WHERE cit.unreconciled_cash_holdings > 1000
                 AND pr.app_role IN ('sales_representative','marketing_representative')
               ORDER BY cit.unreconciled_cash_holdings DESC
               LIMIT 200
            ) c
      ), '[]'::jsonb),

    'uom_leakage_cycle_counts',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(u))
          FROM (
            SELECT icl.id AS cycle_line_id,
                   icl.batch_id,
                   sb.sku_id,
                   p.brand_name AS sku_brand,
                   icl.system_units_snapshot_lsu,
                   icl.physical_units_counted_lsu,
                   icl.variance_base_units,
                   icl.counted_at::text AS counted_at,
                   p.base_unit_label
              FROM public.inventory_cycle_count_lines icl
              JOIN public.stock_batches sb ON sb.batch_id = icl.batch_id
              LEFT JOIN public.products p ON p.id = sb.sku_id
             WHERE icl.resolved_ack = false
               AND abs(icl.variance_base_units) > 0.0001::numeric
             ORDER BY abs(icl.variance_base_units) DESC NULLS LAST, icl.counted_at DESC
             LIMIT 200
          ) u
      ), '[]'::jsonb),

    'cold_chain_clinical_risks',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(r))
          FROM (
            SELECT sb.batch_id,
                   sb.sku_id,
                   p.brand_name AS sku_brand,
                   sb.gtin,
                   sb.serial_number,
                   sb.units_remaining,
                   sb.cold_chain_route_risk,
                   dr.code AS route_code,
                   dr.name AS route_name,
                   COALESCE(sb.gtin,'') <> '' AS has_gs1,
                   CASE
                     WHEN coalesce(sb.serial_number,'') <> '' THEN true
                     ELSE coalesce(p.min_wholesale_price, p.target_retail_price, 0) >= 100
                   END AS high_value_clinical
              FROM public.stock_batches sb
              JOIN public.products p ON p.id = sb.sku_id
              LEFT JOIN public.inventory_route_assignments ir
                ON ir.batch_id = sb.batch_id AND ir.released_at IS NULL
              LEFT JOIN public.delivery_routes dr ON dr.id = ir.route_id
             WHERE p.storage_condition = 'cold_chain'
               AND sb.cold_chain_route_risk = 'MISSING_FRIDGE_LOG'
               AND sb.units_remaining > 0
               AND (
                     coalesce(sb.gtin,'') <> ''
                     OR coalesce(sb.serial_number,'') <> ''
                     OR coalesce(p.min_wholesale_price, p.target_retail_price, 0) >= 100
                   )
             ORDER BY sb.expiry_date ASC NULLS LAST, sb.batch_id
             LIMIT 200
          ) r
      ), '[]'::jsonb),

    'forex_rate_used_usd_denominator_ssp_per_usd', v_rate
  );
END;
$$;
