-- =============================================================
-- Pharma ERP elite layer (GxP immutability, GS1, cartons, delivery)
-- Standalone industry module — toggle via modules_enabled.pharma_erp
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Industry module flag (org settings JSON already supports keys)
-- ----------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS requires_cold_chain boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.products.requires_cold_chain IS
  'When true, SKU must not ship on standard (non-cold) delivery notes without override.';

UPDATE public.products
   SET requires_cold_chain = true
 WHERE storage_condition = 'cold_chain'
   AND requires_cold_chain = false;

CREATE OR REPLACE FUNCTION public.products_sync_requires_cold_chain()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  IF NEW.storage_condition = 'cold_chain' THEN
    NEW.requires_cold_chain := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_sync_cold_chain ON public.products;
CREATE TRIGGER trg_products_sync_cold_chain
  BEFORE INSERT OR UPDATE OF storage_condition, requires_cold_chain
  ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.products_sync_requires_cold_chain();

-- ----------------------------------------------------------------
-- 2. GS1 on batches + storage zones
-- ----------------------------------------------------------------
ALTER TABLE public.stock_batches
  ADD COLUMN IF NOT EXISTS gs1_barcode text;

COMMENT ON COLUMN public.stock_batches.gs1_barcode IS
  'Raw GS1 DataMatrix / element string captured at receipt (GTIN+dates+lot).';

CREATE INDEX IF NOT EXISTS idx_stock_batches_gs1_barcode
  ON public.stock_batches (gs1_barcode)
  WHERE gs1_barcode IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.pharma_storage_zones (
  zone_id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  zone_code   text NOT NULL UNIQUE,
  zone_name   text NOT NULL,
  zone_class  text NOT NULL CHECK (zone_class IN ('standard','cold_chain','controlled')),
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.pharma_storage_zones (zone_code, zone_name, zone_class)
VALUES
  ('STD-01', 'Standard ambient', 'standard'),
  ('COLD-01', '2–8°C cold room', 'cold_chain'),
  ('CTRL-01', 'Controlled substance vault', 'controlled')
ON CONFLICT (zone_code) DO NOTHING;

ALTER TABLE public.stock_batches
  ADD COLUMN IF NOT EXISTS storage_zone_id uuid REFERENCES public.pharma_storage_zones(zone_id);

-- ----------------------------------------------------------------
-- 3. Immutable GxP audit log (append-only)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharma_gxp_audit_log (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_table    text NOT NULL,
  entity_id       uuid NOT NULL,
  action          text NOT NULL CHECK (action IN (
                    'INSERT','UPDATE','ADJUSTMENT','NEW_VERSION','CHECK_IN','SCAN'
                  )),
  reason_code     text,
  actor_id        uuid REFERENCES public.profiles(id),
  payload_before  jsonb,
  payload_after   jsonb,
  correlation_id  uuid,
  created_at      timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.pharma_gxp_audit_log IS
  'Append-only GxP trail — no UPDATE/DELETE permitted (enforced by trigger).';

CREATE INDEX idx_pharma_gxp_audit_entity
  ON public.pharma_gxp_audit_log (entity_table, entity_id, created_at DESC);

ALTER TABLE public.pharma_gxp_audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pharma_gxp_audit_select_finance" ON public.pharma_gxp_audit_log
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ));

CREATE OR REPLACE FUNCTION public.pharma_gxp_audit_deny_mutation()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'pharma_gxp_audit_log is immutable (GxP)';
END;
$$;

DROP TRIGGER IF EXISTS trg_pharma_gxp_audit_immutable ON public.pharma_gxp_audit_log;
CREATE TRIGGER trg_pharma_gxp_audit_immutable
  BEFORE UPDATE OR DELETE ON public.pharma_gxp_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION public.pharma_gxp_audit_deny_mutation();

CREATE OR REPLACE FUNCTION public.pharma_gxp_write_audit(
  p_entity_table text,
  p_entity_id uuid,
  p_action text,
  p_reason_code text,
  p_before jsonb,
  p_after jsonb
) RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.pharma_gxp_audit_log (
    entity_table, entity_id, action, reason_code,
    actor_id, payload_before, payload_after
  ) VALUES (
    p_entity_table, p_entity_id, p_action, p_reason_code,
    auth.uid(), p_before, p_after
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- ----------------------------------------------------------------
-- 4. stock_movements (no DELETE) + invoice GxP versioning columns
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id              uuid REFERENCES public.stock_batches(batch_id),
  sku_id                uuid NOT NULL REFERENCES public.products(id),
  movement_type         text NOT NULL CHECK (movement_type IN (
                          'import','warehouse_in','warehouse_out',
                          'delivery','adjustment','carton_check_in'
                        )),
  quantity_lsu          numeric(18, 6) NOT NULL,
  storage_zone_id       uuid REFERENCES public.pharma_storage_zones(zone_id),
  reference_type        text,
  reference_id          uuid,
  record_version        integer NOT NULL DEFAULT 1,
  supersedes_movement_id uuid REFERENCES public.stock_movements(id),
  reason_code           text CHECK (
                          reason_code IS NULL OR reason_code IN (
                            'Damage','Correction','Return','ExpiryWriteOff',
                            'Theft','Recount','Import','Transfer','Sale','Other'
                          )
                        ),
  notes                 text,
  created_by            uuid REFERENCES public.profiles(id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movements_adjustment_requires_reason
    CHECK (
      movement_type <> 'adjustment'
      OR (reason_code IS NOT NULL AND length(trim(reason_code)) > 0)
    )
);

CREATE INDEX idx_stock_movements_batch ON public.stock_movements (batch_id, created_at DESC);
CREATE INDEX idx_stock_movements_sku ON public.stock_movements (sku_id, created_at DESC);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

CREATE POLICY "stock_movements_select_roles" ON public.stock_movements
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ));

CREATE POLICY "stock_movements_insert_finance" ON public.stock_movements
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN (
    'admin','accounting_assistant','wholesale_manager'
  ));

CREATE OR REPLACE FUNCTION public.pharma_deny_delete_stock_movements()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements cannot be deleted (GxP). Post an adjustment with reason_code instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_stock_movements_no_delete ON public.stock_movements;
CREATE TRIGGER trg_stock_movements_no_delete
  BEFORE DELETE ON public.stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.pharma_deny_delete_stock_movements();

CREATE OR REPLACE FUNCTION public.trg_stock_movements_gxp_audit()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  PERFORM public.pharma_gxp_write_audit(
    'stock_movements', NEW.id,
    CASE WHEN NEW.movement_type = 'adjustment' THEN 'ADJUSTMENT' ELSE 'INSERT' END,
    NEW.reason_code,
    NULL,
    to_jsonb(NEW)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stock_movements_audit ON public.stock_movements;
CREATE TRIGGER trg_stock_movements_audit
  AFTER INSERT ON public.stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_stock_movements_gxp_audit();

-- Invoice GxP columns
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS gxp_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS gxp_supersedes_id uuid REFERENCES public.invoices(id),
  ADD COLUMN IF NOT EXISTS gxp_is_current boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS gxp_adjustment_kind text NOT NULL DEFAULT 'original'
    CHECK (gxp_adjustment_kind IN ('original','correction','void','return')),
  ADD COLUMN IF NOT EXISTS gxp_reason_code text CHECK (
    gxp_reason_code IS NULL OR gxp_reason_code IN (
      'Damage','Correction','Return','PricingError','Duplicate','Other'
    )
  );

CREATE OR REPLACE FUNCTION public.pharma_deny_invoice_delete()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Invoices cannot be deleted (GxP). Create a new version or adjustment with reason_code.';
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_gxp_no_delete ON public.invoices;
CREATE TRIGGER trg_invoices_gxp_no_delete
  BEFORE DELETE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.pharma_deny_invoice_delete();

CREATE OR REPLACE FUNCTION public.pharma_block_invoice_soft_delete()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL AND (OLD.deleted_at IS NULL OR OLD.deleted_at IS DISTINCT FROM NEW.deleted_at) THEN
    RAISE EXCEPTION 'Invoice soft-delete is disabled (GxP). Use gxp_supersede_invoice() with a reason_code.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_gxp_no_soft_delete ON public.invoices;
CREATE TRIGGER trg_invoices_gxp_no_soft_delete
  BEFORE UPDATE OF deleted_at ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.pharma_block_invoice_soft_delete();

CREATE OR REPLACE FUNCTION public.trg_invoices_gxp_audit()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  PERFORM public.pharma_gxp_write_audit(
    'invoices',
    NEW.id,
    CASE
      WHEN TG_OP = 'INSERT' AND NEW.gxp_adjustment_kind <> 'original' THEN 'NEW_VERSION'
      WHEN TG_OP = 'INSERT' THEN 'INSERT'
      ELSE 'UPDATE'
    END,
    NEW.gxp_reason_code,
    CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END,
    to_jsonb(NEW)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_invoices_gxp_audit ON public.invoices;
CREATE TRIGGER trg_invoices_gxp_audit
  AFTER INSERT OR UPDATE ON public.invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_invoices_gxp_audit();

CREATE OR REPLACE FUNCTION public.gxp_supersede_invoice(
  p_invoice_id uuid,
  p_adjustment_kind text,
  p_reason_code text,
  p_notes text DEFAULT NULL
) RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_old public.invoices%ROWTYPE;
  v_new_id uuid;
  v_role public.app_role;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL OR v_role NOT IN ('accounting_assistant','accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  IF p_reason_code IS NULL OR length(trim(p_reason_code)) = 0 THEN
    RAISE EXCEPTION 'reason_code is mandatory for invoice adjustments';
  END IF;

  SELECT * INTO STRICT v_old FROM public.invoices WHERE id = p_invoice_id FOR UPDATE;

  IF NOT v_old.gxp_is_current THEN
    RAISE EXCEPTION 'Only the current GxP version can be superseded';
  END IF;

  UPDATE public.invoices SET gxp_is_current = false WHERE id = p_invoice_id;

  INSERT INTO public.invoices (
    customer_id, invoice_number, invoice_date, due_date,
    total_amount, total_paid, currency, payment_status,
    location, added_by, sell_note, staff_note, source,
    created_by, gxp_version, gxp_supersedes_id, gxp_is_current,
    gxp_adjustment_kind, gxp_reason_code
  ) VALUES (
    v_old.customer_id,
    v_old.invoice_number || '-v' || (v_old.gxp_version + 1)::text,
    v_old.invoice_date,
    v_old.due_date,
    v_old.total_amount,
    v_old.total_paid,
    v_old.currency,
    CASE WHEN p_adjustment_kind = 'void' THEN 'written_off' ELSE v_old.payment_status END,
    v_old.location,
    v_old.added_by,
    coalesce(p_notes, v_old.sell_note),
    v_old.staff_note,
    v_old.source,
    auth.uid(),
    v_old.gxp_version + 1,
    p_invoice_id,
    true,
    p_adjustment_kind,
    p_reason_code
  ) RETURNING id INTO v_new_id;

  RETURN v_new_id;
END;
$$;

-- ----------------------------------------------------------------
-- 5. GS1 DataMatrix parse (warehouse quick scan)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.parse_gs1_datamatrix(p_raw text)
  RETURNS jsonb
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = public
AS $$
DECLARE
  v text := trim(coalesce(p_raw, ''));
  v_gtin text;
  v_expiry text;
  v_batch text;
  v_serial text;
  m text[];
BEGIN
  IF v = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'empty');
  END IF;

  -- Parentheses human-readable: (01)GTIN(17)YYMMDD(10)LOT(21)SERIAL
  IF v ~ '^\(01\)' OR v ~ '\(01\)' THEN
    v_gtin := substring(v from '\(01\)(\d{8,14})');
    v_expiry := substring(v from '\(17\)(\d{6})');
    v_batch := substring(v from '\(10\)([^\(]+)');
    v_serial := substring(v from '\(21\)([^\(]+)');
  ELSE
    -- FNC1 / GS element strings: 01 + 14 digit GTIN, 17 + 6 expiry, 10 + lot
    m := regexp_match(v, '01(\d{14})');
    IF m IS NOT NULL THEN v_gtin := m[1]; END IF;
    m := regexp_match(v, '17(\d{6})');
    IF m IS NOT NULL THEN v_expiry := m[1]; END IF;
    m := regexp_match(v, '10([^\x1D]+)');
    IF m IS NOT NULL THEN v_batch := m[1]; END IF;
    m := regexp_match(v, '21([^\x1D]+)');
    IF m IS NOT NULL THEN v_serial := m[1]; END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', v_gtin IS NOT NULL,
    'gtin', v_gtin,
    'expiry_yymmdd', v_expiry,
    'expiry_date',
      CASE
        WHEN v_expiry IS NOT NULL AND length(v_expiry) = 6
          THEN to_char(
            make_date(
              2000 + substring(v_expiry, 1, 2)::int,
              substring(v_expiry, 3, 2)::int,
              substring(v_expiry, 5, 2)::int
            ),
            'YYYY-MM-DD'
          )
        ELSE NULL
      END,
    'batch_lot', nullif(trim(v_batch), ''),
    'serial_number', nullif(trim(v_serial), ''),
    'raw', v
  );
END;
$$;

-- ----------------------------------------------------------------
-- 6. Wholesale cartons (container → many packs → check-in)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharma_wholesale_cartons (
  carton_id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  carton_code         text NOT NULL UNIQUE,
  gs1_sscc            text,
  pack_count          integer NOT NULL CHECK (pack_count > 0),
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending','checked_in','cancelled')),
  storage_zone_id     uuid REFERENCES public.pharma_storage_zones(zone_id),
  checked_in_at       timestamptz,
  checked_in_by       uuid REFERENCES public.profiles(id),
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pharma_carton_packs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  carton_id       uuid NOT NULL REFERENCES public.pharma_wholesale_cartons(carton_id) ON DELETE CASCADE,
  pack_ordinal    integer NOT NULL CHECK (pack_ordinal > 0),
  sku_id          uuid NOT NULL REFERENCES public.products(id),
  gtin            text,
  batch_lot       text,
  expiry_date     date,
  units_lsu       numeric(18, 6) NOT NULL CHECK (units_lsu > 0),
  gs1_barcode     text,
  stock_batch_id  uuid REFERENCES public.stock_batches(batch_id),
  UNIQUE (carton_id, pack_ordinal)
);

ALTER TABLE public.pharma_wholesale_cartons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharma_carton_packs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pharma_carton_select" ON public.pharma_wholesale_cartons
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ));

CREATE POLICY "pharma_carton_write" ON public.pharma_wholesale_cartons
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'))
  WITH CHECK (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'));

CREATE POLICY "pharma_carton_packs_select" ON public.pharma_carton_packs
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ));

CREATE POLICY "pharma_carton_packs_write" ON public.pharma_carton_packs
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'))
  WITH CHECK (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'));

CREATE OR REPLACE FUNCTION public.pharma_carton_gate_check_in(p_carton_code text)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_carton public.pharma_wholesale_cartons%ROWTYPE;
  v_pack record;
  v_batch_id uuid;
  v_checked integer := 0;
  v_zone uuid;
BEGIN
  IF public.get_app_role() NOT IN ('admin','accounting_assistant','wholesale_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO STRICT v_carton
    FROM public.pharma_wholesale_cartons
   WHERE carton_code = trim(p_carton_code)
      OR gs1_sscc = trim(p_carton_code)
   FOR UPDATE;

  IF v_carton.status = 'checked_in' THEN
    RETURN jsonb_build_object('ok', true, 'already_checked_in', true, 'carton_id', v_carton.carton_id);
  END IF;

  v_zone := v_carton.storage_zone_id;

  FOR v_pack IN
    SELECT * FROM public.pharma_carton_packs WHERE carton_id = v_carton.carton_id ORDER BY pack_ordinal
  LOOP
    INSERT INTO public.stock_batches (
      sku_id, expiry_date, total_units, units_remaining,
      gtin, serial_number, gs1_barcode, storage_zone_id, quarantine_status
    ) VALUES (
      v_pack.sku_id,
      coalesce(v_pack.expiry_date, CURRENT_DATE + interval '365 days'),
      v_pack.units_lsu,
      v_pack.units_lsu,
      v_pack.gtin,
      NULL,
      v_pack.gs1_barcode,
      v_zone,
      'active'
    )
    RETURNING batch_id INTO v_batch_id;

    UPDATE public.pharma_carton_packs
       SET stock_batch_id = v_batch_id
     WHERE id = v_pack.id;

    INSERT INTO public.stock_movements (
      batch_id, sku_id, movement_type, quantity_lsu,
      storage_zone_id, reference_type, reference_id, reason_code, created_by
    ) VALUES (
      v_batch_id, v_pack.sku_id, 'carton_check_in', v_pack.units_lsu,
      v_zone, 'pharma_wholesale_cartons', v_carton.carton_id, 'Import', auth.uid()
    );

    v_checked := v_checked + 1;
  END LOOP;

  UPDATE public.pharma_wholesale_cartons
     SET status = 'checked_in',
         checked_in_at = now(),
         checked_in_by = auth.uid()
   WHERE carton_id = v_carton.carton_id;

  PERFORM public.pharma_gxp_write_audit(
    'pharma_wholesale_cartons', v_carton.carton_id, 'CHECK_IN', 'Import',
    NULL,
    jsonb_build_object('packs_checked_in', v_checked)
  );

  RETURN jsonb_build_object(
    'ok', true,
    'carton_id', v_carton.carton_id,
    'packs_checked_in', v_checked
  );
END;
$$;

-- ----------------------------------------------------------------
-- 7. Delivery notes (standard vs cold chain)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pharma_delivery_notes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  note_number     text NOT NULL UNIQUE,
  note_class      text NOT NULL DEFAULT 'standard'
                    CHECK (note_class IN ('standard','cold_chain')),
  delivery_date   date NOT NULL DEFAULT CURRENT_DATE,
  route_code      text,
  status          text NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','released','delivered','cancelled')),
  created_by      uuid REFERENCES public.profiles(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pharma_delivery_note_lines (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_note_id  uuid NOT NULL REFERENCES public.pharma_delivery_notes(id) ON DELETE CASCADE,
  sku_id            uuid NOT NULL REFERENCES public.products(id),
  quantity_lsu      numeric(18, 6) NOT NULL CHECK (quantity_lsu > 0),
  batch_id          uuid REFERENCES public.stock_batches(batch_id)
);

ALTER TABLE public.pharma_delivery_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharma_delivery_note_lines ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pharma_dn_select" ON public.pharma_delivery_notes
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ));

CREATE POLICY "pharma_dn_write" ON public.pharma_delivery_notes
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'))
  WITH CHECK (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'));

CREATE POLICY "pharma_dn_lines_select" ON public.pharma_delivery_note_lines
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ));

CREATE POLICY "pharma_dn_lines_write" ON public.pharma_delivery_note_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'))
  WITH CHECK (public.get_app_role() IN ('admin','accounting_assistant','wholesale_manager'));

-- ----------------------------------------------------------------
-- 8. Batch genealogy RPC
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_pharma_batch_genealogy(p_batch_id uuid)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_events jsonb;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin','ceo','accountant','accounting_assistant','auditor','wholesale_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.occurred_at), '[]'::jsonb)
    INTO v_events
    FROM (
      SELECT 'import'::text AS stage,
             sm.created_at AS occurred_at,
             sm.quantity_lsu AS qty,
             sm.reason_code,
             sm.reference_type,
             sm.reference_id
        FROM public.stock_movements sm
       WHERE sm.batch_id = p_batch_id
         AND sm.movement_type IN ('import','carton_check_in','warehouse_in')
      UNION ALL
      SELECT 'warehouse'::text,
             sm.created_at,
             sm.quantity_lsu,
             sm.reason_code,
             sm.reference_type,
             sm.reference_id
        FROM public.stock_movements sm
       WHERE sm.batch_id = p_batch_id
         AND sm.movement_type = 'warehouse_out'
      UNION ALL
      SELECT 'delivery'::text,
             sm.created_at,
             sm.quantity_lsu,
             sm.reason_code,
             'invoice_allocation'::text,
             isa.id
        FROM public.invoice_stock_allocations isa
        JOIN public.invoice_line_items ili ON ili.id = isa.invoice_line_id
       WHERE isa.batch_id = p_batch_id
      UNION ALL
      SELECT 'landed_cost'::text,
             lcs.created_at,
             lb.basis_weight_snap,
             lcs.allocation_basis,
             'landed_cost_shipments'::text,
             lcs.id
        FROM public.landed_cost_shipment_batches lb
        JOIN public.landed_cost_shipments lcs ON lcs.id = lb.shipment_id
       WHERE lb.batch_id = p_batch_id
    ) e;

  RETURN jsonb_build_object('batch_id', p_batch_id, 'events', v_events);
END;
$$;

-- Extend admin smart alerts (cold chain on standard delivery note)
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
  v_base jsonb;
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

  v_base := jsonb_build_object(
    'expiry_loss_batches',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(t))
          FROM (
            SELECT sb.batch_id, sb.sku_id, p.brand_name AS sku_brand,
                   sb.expiry_date::text AS expiry_date,
                   sb.units_remaining, sb.units_expiring_soon,
                   sb.units_sold_per_day_roll30, sb.inventory_risk_flag,
                   p.base_unit_label
              FROM public.stock_batches sb
              LEFT JOIN public.products p ON p.id = sb.sku_id
             WHERE sb.inventory_risk_flag = 'EXPIRED_LOSS_RISK'
             ORDER BY sb.expiry_date ASC LIMIT 200
          ) t
      ), '[]'::jsonb),
    'unreconciled_cash_above_threshold_usd_equiv',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(c))
          FROM (
              SELECT cit.user_id, pr.full_name, pr.app_role::text,
                     cit.unreconciled_usd, cit.unreconciled_ssp, cit.unreconciled_cash_holdings
                FROM public.cash_in_custody_tracking cit
                JOIN public.profiles pr ON pr.id = cit.user_id
               WHERE cit.unreconciled_cash_holdings > 1000
                 AND pr.app_role IN ('sales_representative','marketing_representative')
               ORDER BY cit.unreconciled_cash_holdings DESC LIMIT 200
            ) c
      ), '[]'::jsonb),
    'uom_leakage_cycle_counts',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(u))
          FROM (
            SELECT icl.id AS cycle_line_id, icl.batch_id, sb.sku_id, p.brand_name AS sku_brand,
                   icl.system_units_snapshot_lsu, icl.physical_units_counted_lsu,
                   icl.variance_base_units, icl.counted_at::text AS counted_at, p.base_unit_label
              FROM public.inventory_cycle_count_lines icl
              JOIN public.stock_batches sb ON sb.batch_id = icl.batch_id
              LEFT JOIN public.products p ON p.id = sb.sku_id
             WHERE icl.resolved_ack = false AND abs(icl.variance_base_units) > 0.0001
             ORDER BY abs(icl.variance_base_units) DESC LIMIT 200
          ) u
      ), '[]'::jsonb),
    'cold_chain_clinical_risks',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(r))
          FROM (
            SELECT sb.batch_id, sb.sku_id, p.brand_name AS sku_brand, sb.gtin, sb.serial_number,
                   sb.units_remaining, sb.cold_chain_route_risk,
                   dr.code AS route_code, dr.name AS route_name
              FROM public.stock_batches sb
              JOIN public.products p ON p.id = sb.sku_id
              LEFT JOIN public.inventory_route_assignments ir
                ON ir.batch_id = sb.batch_id AND ir.released_at IS NULL
              LEFT JOIN public.delivery_routes dr ON dr.id = ir.route_id
             WHERE p.storage_condition = 'cold_chain'
               AND sb.cold_chain_route_risk = 'MISSING_FRIDGE_LOG'
               AND sb.units_remaining > 0
             ORDER BY sb.expiry_date ASC LIMIT 200
          ) r
      ), '[]'::jsonb),
    'cold_chain_standard_delivery_warnings',
      COALESCE((
        SELECT jsonb_agg(to_jsonb(w))
          FROM (
            SELECT dn.id AS delivery_note_id,
                   dn.note_number,
                   dn.delivery_date::text AS delivery_date,
                   p.id AS sku_id,
                   p.brand_name AS sku_brand,
                   dnl.quantity_lsu,
                   dn.status
              FROM public.pharma_delivery_notes dn
              JOIN public.pharma_delivery_note_lines dnl ON dnl.delivery_note_id = dn.id
              JOIN public.products p ON p.id = dnl.sku_id
             WHERE dn.note_class = 'standard'
               AND dn.status IN ('draft','released')
               AND p.requires_cold_chain = true
             ORDER BY dn.delivery_date DESC LIMIT 200
          ) w
      ), '[]'::jsonb),
    'forex_rate_used_usd_denominator_ssp_per_usd', v_rate
  );

  RETURN v_base;
END;
$$;

ALTER TABLE public.pharma_storage_zones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pharma_zones_read" ON public.pharma_storage_zones
  FOR SELECT TO authenticated
  USING (true);
CREATE POLICY "pharma_zones_admin" ON public.pharma_storage_zones
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin','ceo'))
  WITH CHECK (public.get_app_role() IN ('admin','ceo'));
