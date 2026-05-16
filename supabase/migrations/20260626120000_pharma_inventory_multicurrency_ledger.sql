-- =============================================================
-- Migration: pharma intelligent inventory + multicurrency snapshot
-- Purpose: stock_batches (FEFO + velocity/risk flags), invoice lines,
--          landed cost allocation, custody USD-equivalent tracking,
--          triple-leg invoice snapshot at spot FX, admin smart alerts RPC.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Invoices: capture SSP/USD volatility context at issuance
-- ----------------------------------------------------------------
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS spot_exchange_rate numeric(18, 8),
  ADD COLUMN IF NOT EXISTS spot_rate_captured_at timestamptz;

-- Functional USD headline (SSP ÷ SSP-per-USD rate from forex_rates.rate)
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS amount_functional_usd numeric(18, 6)
  GENERATED ALWAYS AS (
    CASE
      WHEN currency = 'USD' THEN total_amount
      WHEN currency = 'SSP'
        AND spot_exchange_rate IS NOT NULL
        AND spot_exchange_rate > 0
        THEN ROUND((total_amount / spot_exchange_rate)::numeric, 6)
      ELSE NULL
    END
  ) STORED;

COMMENT ON COLUMN public.invoices.spot_exchange_rate IS
  'SSP per 1 USD (same convention as forex_rates.rate) stamped at invoice time.';
COMMENT ON COLUMN public.invoices.amount_functional_usd IS
  'Invoice total translated to USD at invoice spot rate when currency is SSP.';

UPDATE public.invoices
SET spot_exchange_rate = 1,
    spot_rate_captured_at = COALESCE(spot_rate_captured_at, created_at)
WHERE currency = 'USD'
  AND spot_exchange_rate IS NULL;

CREATE OR REPLACE FUNCTION public.invoices_capture_spot_exchange_rate()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_rate numeric;
BEGIN
  IF NEW.currency = 'USD' THEN
    NEW.spot_exchange_rate := COALESCE(NEW.spot_exchange_rate, 1);
    NEW.spot_rate_captured_at :=
      COALESCE(NEW.spot_rate_captured_at, now());

  ELSIF NEW.currency = 'SSP' THEN
    NEW.spot_rate_captured_at := COALESCE(NEW.spot_rate_captured_at, now());

    IF NEW.spot_exchange_rate IS NOT NULL THEN
      RETURN NEW;
    END IF;

    SELECT fr.rate
      INTO v_rate
    FROM public.forex_rates AS fr
    ORDER BY fr.effective_date DESC NULLS LAST, fr.created_at DESC NULLS LAST
    LIMIT 1;

    NEW.spot_exchange_rate := v_rate;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_capture_spot ON public.invoices;
CREATE TRIGGER trg_invoices_capture_spot
  BEFORE INSERT OR UPDATE OF currency, total_amount
  ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.invoices_capture_spot_exchange_rate();

COMMENT ON FUNCTION public.invoices_capture_spot_exchange_rate() IS
  'Stamps SSP per USD FX from forex_rates (or preserves caller override) whenever an invoice writes.';

-- ----------------------------------------------------------------
-- 2. stock_batches (“Intelligent Inventory” truth layer)
-- ----------------------------------------------------------------
CREATE TABLE public.stock_batches (
  batch_id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id              uuid NOT NULL REFERENCES public.products(id),
  expiry_date         date NOT NULL,
  mfg_date            date,
  total_units         numeric(18, 6) NOT NULL CHECK (total_units >= 0),
  units_remaining     numeric(18, 6) NOT NULL CHECK (units_remaining >= 0),
  quarantine_status   text NOT NULL DEFAULT 'active'
    CHECK (quarantine_status IN ('active','quarantine','released','blocked')),
  landed_cost_unit    numeric(18, 8) NOT NULL DEFAULT 0,
  cube_m3             numeric(18, 8),
  gross_weight_kg     numeric(18, 8),
  units_sold_per_day_roll30 numeric(18, 8),
  units_expiring_soon numeric(18, 8),
  inventory_risk_flag text
    CHECK (inventory_risk_flag IS NULL OR inventory_risk_flag = 'EXPIRED_LOSS_RISK'),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_units_remaining_lte_total
    CHECK (units_remaining <= total_units)
);

COMMENT ON TABLE public.stock_batches IS
  'Discrete inventory lots for pharma-style FEFO, landed cost absorption, expiry risk.';
CREATE INDEX idx_stock_batches_sku_expiry
  ON public.stock_batches (sku_id, expiry_date ASC, batch_id);

CREATE TRIGGER trg_stock_batches_updated_at
  BEFORE UPDATE ON public.stock_batches
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.stock_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "stock_batches_admin_all" ON public.stock_batches
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "stock_batches_finance_roles_select" ON public.stock_batches
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo','admin'
  ));

CREATE POLICY "stock_batches_aa_maintain" ON public.stock_batches
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN ('accounting_assistant','admin'));

CREATE POLICY "stock_batches_aa_update" ON public.stock_batches
  FOR UPDATE TO authenticated
  USING (public.get_app_role() IN ('accounting_assistant','admin'))
  WITH CHECK (public.get_app_role() IN ('accounting_assistant','admin'));

-- ----------------------------------------------------------------
-- 3. Invoice detail + FEFO allocations
-- ----------------------------------------------------------------
CREATE TABLE public.invoice_line_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  sku_id          uuid NOT NULL REFERENCES public.products(id),
  quantity        numeric(18, 6) NOT NULL CHECK (quantity > 0),
  unit_price      numeric(18, 6),
  line_total      numeric(18, 6) NOT NULL DEFAULT 0,
  fefo_allocated  boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_invoice_line_invoice ON public.invoice_line_items(invoice_id);
CREATE INDEX idx_invoice_line_sku ON public.invoice_line_items(sku_id);

ALTER TABLE public.invoice_line_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invoice_lines_admin_all" ON public.invoice_line_items
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "invoice_lines_read_roles_select" ON public.invoice_line_items
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo'
  ));

CREATE POLICY "invoice_lines_aa_write" ON public.invoice_line_items
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');


CREATE TABLE public.invoice_stock_allocations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_line_id   uuid NOT NULL REFERENCES public.invoice_line_items(id) ON DELETE CASCADE,
  batch_id          uuid NOT NULL REFERENCES public.stock_batches(batch_id),
  quantity          numeric(18, 6) NOT NULL CHECK (quantity > 0),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_line_id, batch_id)
);

CREATE INDEX idx_invoice_alloc_line ON public.invoice_stock_allocations(invoice_line_id);
CREATE INDEX idx_invoice_alloc_batch ON public.invoice_stock_allocations(batch_id);

ALTER TABLE public.invoice_stock_allocations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invoice_alloc_admin_all" ON public.invoice_stock_allocations
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "invoice_alloc_read_roles_select" ON public.invoice_stock_allocations
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'wholesale_manager','accounting_assistant','accountant','auditor','ceo'
  ));

CREATE POLICY "invoice_alloc_aa_write" ON public.invoice_stock_allocations
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE OR REPLACE FUNCTION public.restore_invoice_stock_allocation_on_delete()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  UPDATE public.stock_batches
     SET units_remaining = units_remaining + OLD.quantity,
         updated_at = now()
   WHERE batch_id = OLD.batch_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoice_alloc_restore ON public.invoice_stock_allocations;
CREATE TRIGGER trg_invoice_alloc_restore
  AFTER DELETE ON public.invoice_stock_allocations
  FOR EACH ROW
  EXECUTE FUNCTION public.restore_invoice_stock_allocation_on_delete();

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

    SELECT units_remaining INTO STRICT v_take
      FROM public.stock_batches
     WHERE batch_id = v_batch.batch_id;

    v_take := LEAST(v_need, v_take);

    IF v_take <= 0 THEN
      CONTINUE;
    END IF;

    UPDATE public.stock_batches
       SET units_remaining = units_remaining - v_take,
           updated_at = now()
     WHERE batch_id = v_batch.batch_id;

    INSERT INTO public.invoice_stock_allocations (
      invoice_line_id, batch_id, quantity
    ) VALUES (
      p_invoice_line_id, v_batch.batch_id, v_take
    );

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

CREATE OR REPLACE FUNCTION public.finalize_invoice_fefo_allocations(p_invoice_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_line_id uuid;
  v_role    public.app_role;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN (
       'accounting_assistant','admin','wholesale_manager')
  THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  FOR v_line_id IN
    SELECT id FROM public.invoice_line_items WHERE invoice_id = p_invoice_id
  LOOP
    PERFORM public.allocate_invoice_inventory_fefo(v_line_id);
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------
-- 4. Sales Velocity Engine batch flags (30‑day avg vs days-to-expiry)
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
           SUM(ili.quantity)::numeric / 30.0 AS units_per_day
      FROM public.invoice_line_items ili
      JOIN public.invoices inv ON inv.id = ili.invoice_id
     WHERE inv.invoice_date >= CURRENT_DATE - interval '30 days'
     GROUP BY ili.sku_id
  ),
  keyed AS (
    SELECT DISTINCT sb.sku_id FROM public.stock_batches sb
  ),
  mp AS (
    SELECT keyed.sku_id,
           sv.units_per_day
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
           WHEN sb.quarantine_status <> 'active' THEN NULL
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
  'Rolling 30d units/day per SKU vs batch days-to-expiry; flags EXPIRED_LOSS_RISK when units outweigh projected clears.';

-- ----------------------------------------------------------------
-- 5. Triple-entry snapshot ledger (native dual + FX governance lane)
-- ----------------------------------------------------------------
CREATE TABLE public.triple_entry_journal_lines (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id            uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  line_no               smallint NOT NULL CHECK (line_no BETWEEN 1 AND 3),
  leg_role              text NOT NULL CHECK (leg_role IN (
                          'NATIVE_DUAL_DEBIT',
                          'NATIVE_DUAL_CREDIT',
                          'FX_GOVERNANCE_BRIDGE'
                        )),
  native_debit          numeric(18, 6) NOT NULL DEFAULT 0,
  native_credit         numeric(18, 6) NOT NULL DEFAULT 0,
  native_currency       text NOT NULL CHECK (native_currency IN ('USD','SSP')),
  functional_debit_usd  numeric(18, 6) NOT NULL DEFAULT 0,
  functional_credit_usd numeric(18, 6) NOT NULL DEFAULT 0,
  spot_exchange_rate    numeric(18, 8),
  memo                  text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_id, line_no)
);

ALTER TABLE public.triple_entry_journal_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY "triple_journal_admin_all" ON public.triple_entry_journal_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "triple_journal_read_roles_select" ON public.triple_entry_journal_lines
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','wholesale_manager','admin'
  ));

CREATE POLICY "triple_journal_aa_write" ON public.triple_entry_journal_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');


CREATE OR REPLACE FUNCTION public.seed_triple_entry_invoice_shadow()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_spot numeric;
  v_func numeric;
BEGIN
  DELETE FROM public.triple_entry_journal_lines WHERE invoice_id = NEW.id;

  v_spot := COALESCE(NULLIF(NEW.spot_exchange_rate, 0), CASE WHEN NEW.currency = 'USD' THEN 1 END);

  IF NEW.currency = 'SSP' THEN
    IF v_spot IS NULL THEN
      RETURN NEW;
    END IF;
    v_func := ROUND((NEW.total_amount / v_spot)::numeric, 6);
  ELSE
    v_func := NEW.total_amount;
    v_spot := COALESCE(v_spot, 1);
  END IF;

  INSERT INTO public.triple_entry_journal_lines (
    invoice_id, line_no, leg_role,
    native_debit, native_credit, native_currency,
    functional_debit_usd, functional_credit_usd,
    spot_exchange_rate, memo
  )
  VALUES
    (NEW.id, 1, 'NATIVE_DUAL_DEBIT',
     NEW.total_amount, 0, NEW.currency::text,
     0, 0, v_spot, 'Operational document — receivable uplift (native currency)'),

    (NEW.id, 2, 'NATIVE_DUAL_CREDIT',
     0, NEW.total_amount, NEW.currency::text,
     0, 0, v_spot, 'Operational document — revenue recognition (native currency)'),

    (NEW.id, 3, 'FX_GOVERNANCE_BRIDGE',
     0, 0, 'USD',
     v_func, v_func, v_spot,
     'Treasury / governance FX mirror expressed in USD at invoice spot_rate');

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.seed_triple_entry_invoice_shadow() IS
  'Materializes triple ledger legs (native dual-entry + FX bridge) anchored to invoices.spot_exchange_rate.';

DROP TRIGGER IF EXISTS trg_invoices_seed_triple ON public.invoices;
CREATE TRIGGER trg_invoices_seed_triple
  AFTER INSERT OR UPDATE OF currency, total_amount, spot_exchange_rate
  ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.seed_triple_entry_invoice_shadow();

-- ----------------------------------------------------------------
-- 6. Cash in custody tracking (mirror custody_balances + USD equiv.)
-- ----------------------------------------------------------------
CREATE TABLE public.cash_in_custody_tracking (
  user_id                    uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  unreconciled_usd           numeric(18, 6) NOT NULL DEFAULT 0,
  unreconciled_ssp           numeric(18, 6) NOT NULL DEFAULT 0,
  unreconciled_cash_holdings numeric(18, 6) NOT NULL DEFAULT 0,
  last_refreshed_at          timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.cash_in_custody_tracking IS
  'Snapshot of unreconciled field custody per profile; SSP converted with latest forex_rates.';

ALTER TABLE public.cash_in_custody_tracking ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cash_track_admin_select" ON public.cash_in_custody_tracking
  FOR SELECT TO authenticated
  USING (public.get_app_role() = 'admin');

CREATE POLICY "cash_track_roles_select" ON public.cash_in_custody_tracking
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','wholesale_manager'
  ));

CREATE POLICY "cash_track_self_select" ON public.cash_in_custody_tracking
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "cash_track_service_write" ON public.cash_in_custody_tracking
  FOR ALL TO authenticated
  USING (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');


CREATE OR REPLACE FUNCTION public.refresh_cash_in_custody_row(p_profile_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_usd numeric;
  v_ssp numeric;
  v_rate numeric;
  v_equiv numeric;
BEGIN
  SELECT COALESCE(SUM(balance) FILTER (WHERE currency = 'USD'), 0),
         COALESCE(SUM(balance) FILTER (WHERE currency = 'SSP'), 0)
    INTO v_usd, v_ssp
    FROM public.custody_balances
   WHERE profile_id = p_profile_id;

  SELECT rate
    INTO v_rate
    FROM public.forex_rates
   ORDER BY effective_date DESC NULLS LAST
   LIMIT 1;

  v_rate := NULLIF(v_rate, 0);
  v_equiv := v_usd + CASE WHEN v_rate IS NOT NULL THEN v_ssp / v_rate ELSE v_ssp END;

  DELETE FROM public.cash_in_custody_tracking WHERE user_id = p_profile_id
    AND v_usd = 0 AND v_ssp = 0;

  IF v_usd = 0 AND v_ssp = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.cash_in_custody_tracking (
    user_id, unreconciled_usd, unreconciled_ssp, unreconciled_cash_holdings, last_refreshed_at
  ) VALUES (
    p_profile_id, v_usd, v_ssp, v_equiv, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    unreconciled_usd           = EXCLUDED.unreconciled_usd,
    unreconciled_ssp           = EXCLUDED.unreconciled_ssp,
    unreconciled_cash_holdings = EXCLUDED.unreconciled_cash_holdings,
    last_refreshed_at          = EXCLUDED.last_refreshed_at;
END;
$$;


CREATE OR REPLACE FUNCTION public.trg_touch_cash_in_custody_tracking()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_pid uuid;
BEGIN
  v_pid := COALESCE(NEW.profile_id, OLD.profile_id);
  PERFORM public.refresh_cash_in_custody_row(v_pid);
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_custody_balances_mirror ON public.custody_balances;
CREATE TRIGGER trg_custody_balances_mirror
  AFTER INSERT OR DELETE OR UPDATE OF balance ON public.custody_balances
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_touch_cash_in_custody_tracking();

-- ----------------------------------------------------------------
-- 7. Landed-cost attribution shipments
-- ----------------------------------------------------------------
CREATE TABLE public.landed_cost_shipments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  freight_total      numeric(18, 6) NOT NULL DEFAULT 0 CHECK (freight_total >= 0),
  customs_total      numeric(18, 6) NOT NULL DEFAULT 0 CHECK (customs_total >= 0),
  clearing_fees      numeric(18, 6) NOT NULL DEFAULT 0 CHECK (clearing_fees >= 0),
  allocation_basis   text NOT NULL DEFAULT 'value'
                        CHECK (allocation_basis IN ('value','volume')),
  notes              text,
  created_by         uuid REFERENCES public.profiles(id),
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.landed_cost_shipment_batches (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id    uuid NOT NULL REFERENCES public.landed_cost_shipments(id) ON DELETE CASCADE,
  batch_id       uuid NOT NULL REFERENCES public.stock_batches(batch_id),
  basis_weight_snap numeric(18, 10) NOT NULL CHECK (basis_weight_snap > 0),
  UNIQUE (shipment_id, batch_id)
);

COMMENT ON COLUMN public.landed_cost_shipment_batches.basis_weight_snap IS
  'Snapshot weight for allocation (value SSP/USD lump or volume kg/m³ composite at booking time).';

ALTER TABLE public.landed_cost_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landed_cost_shipment_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "landed_ship_admin_aa" ON public.landed_cost_shipments
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','accounting_assistant'))
  WITH CHECK (public.get_app_role() IN ('admin','accounting_assistant'));

CREATE POLICY "landed_ship_roles_select" ON public.landed_cost_shipments
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant','auditor','ceo','wholesale_manager'));

CREATE POLICY "landed_line_admin_aa" ON public.landed_cost_shipment_batches
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','accounting_assistant'))
  WITH CHECK (public.get_app_role() IN ('admin','accounting_assistant'));

CREATE POLICY "landed_line_roles_select" ON public.landed_cost_shipment_batches
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant','auditor','ceo','wholesale_manager'));


CREATE OR REPLACE FUNCTION public.apply_landed_cost_attribution(p_shipment_id uuid)
  RETURNS numeric
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_pool       numeric;
  v_den        numeric;
  v_ship       record;
BEGIN
  IF public.get_app_role() NOT IN ('admin','accounting_assistant') THEN
    RAISE EXCEPTION 'Only finance roles may allocate landed costs';
  END IF;

  SELECT * INTO STRICT v_ship FROM public.landed_cost_shipments WHERE id = p_shipment_id FOR UPDATE;

  v_pool := COALESCE(v_ship.freight_total, 0)
          + COALESCE(v_ship.customs_total, 0)
          + COALESCE(v_ship.clearing_fees, 0);

  IF v_pool <= 0 THEN
    RAISE EXCEPTION 'Landed cost pool must be > 0';
  END IF;

  SELECT SUM(basis_weight_snap) INTO v_den
    FROM public.landed_cost_shipment_batches
   WHERE shipment_id = p_shipment_id;

  IF v_den IS NULL OR v_den <= 0 THEN
    RAISE EXCEPTION 'Shipment batches missing positive basis weights';
  END IF;

  UPDATE public.stock_batches sb
     SET landed_cost_unit = sb.landed_cost_unit
                          + ROUND(
                              (
                                v_pool * lb.basis_weight_snap / v_den
                              )
                              /
                              NULLIF(sb.total_units, 0)::numeric,
                              8),
         updated_at = now()
    FROM public.landed_cost_shipment_batches lb
   WHERE lb.shipment_id = p_shipment_id
     AND lb.batch_id = sb.batch_id;

  RETURN v_pool;
END;
$$;

COMMENT ON FUNCTION public.apply_landed_cost_attribution(uuid) IS
  'Splits freight+customs+clearing pro-rata across snapshot basis weights onto stock_batches.landed_cost_unit.';

-- Helpers to prep landed_cost_shipment_batches from live batch metrics ------------
CREATE OR REPLACE FUNCTION public.preview_landed_cost_basis_for_batches(
  p_basis text,
  p_batches uuid[]
)
  RETURNS TABLE (batch_id uuid, basis_weight numeric)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  IF public.get_app_role() NOT IN ('admin','accounting_assistant','accountant','ceo','auditor') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  IF p_batches IS NULL OR array_length(p_batches, 1) IS NULL THEN
    RETURN;
  END IF;

  IF p_basis = 'value' THEN
    RETURN QUERY
    SELECT sb.batch_id,
           GREATEST(
             COALESCE(p.min_wholesale_price::numeric * sb.total_units, 0)::numeric,
             0.000001::numeric
           ) AS basis_weight
      FROM public.stock_batches sb
      JOIN public.products p ON p.id = sb.sku_id
     WHERE sb.batch_id = ANY (p_batches);
  ELSIF p_basis = 'volume' THEN
    RETURN QUERY
    SELECT sb.batch_id,
           GREATEST(
             COALESCE(
               NULLIF(sb.gross_weight_kg, 0),
               sb.cube_m3,
               sb.total_units
             ),
             0.000001
           ) AS basis_weight
      FROM public.stock_batches sb
     WHERE sb.batch_id = ANY (p_batches);
  ELSE
    RAISE EXCEPTION 'Invalid basis % (expect value | volume)', p_basis;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.preview_landed_cost_basis_for_batches(text, uuid[])
  IS 'Derives allocator weights using price×units (value) or weight/m³/unit fallback volume.';

-- ----------------------------------------------------------------
-- 8. Admin alerts RPC + backfills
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
  END IF;

  RETURN jsonb_build_object(
    'expiry_loss_batches',
    COALESCE(
      (
        SELECT jsonb_agg(to_jsonb(t))
          FROM (
            SELECT sb.batch_id,
                   sb.sku_id,
                   p.brand_name AS sku_brand,
                   sb.expiry_date::text AS expiry_date,
                   sb.units_remaining,
                   sb.units_expiring_soon,
                   sb.units_sold_per_day_roll30,
                   sb.inventory_risk_flag
              FROM public.stock_batches sb
              LEFT JOIN public.products p ON p.id = sb.sku_id
             WHERE sb.inventory_risk_flag = 'EXPIRED_LOSS_RISK'
             ORDER BY sb.expiry_date ASC, sb.batch_id
             LIMIT 200
          ) t
      ), '[]'::jsonb),

    'unreconciled_cash_above_threshold_usd_equiv',
      COALESCE(
        (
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

    'forex_rate_used_usd_denominator_ssp_per_usd', v_rate
  );
END;
$$;


CREATE OR REPLACE FUNCTION public.refresh_cash_row_for_all_profiles()
  RETURNS integer
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
  r uuid;
BEGIN
  FOR r IN SELECT DISTINCT profile_id FROM public.custody_balances
  LOOP
    PERFORM public.refresh_cash_in_custody_row(r);
    v_count := v_count + 1;
  END LOOP;

  DELETE FROM public.cash_in_custody_tracking ct
    WHERE NOT EXISTS (
      SELECT 1 FROM public.custody_balances cb WHERE cb.profile_id = ct.user_id
    );

  RETURN v_count;
END;
$$;

SELECT public.refresh_cash_row_for_all_profiles();
