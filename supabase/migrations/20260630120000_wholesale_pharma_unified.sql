-- High-volume wholesale ERP + GxP: inventory, discounting, document pipeline, rep cash.
-- Safe to re-run sections via IF NOT EXISTS / DO blocks.

-- ── 1. Roles ────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'app_role' AND e.enumlabel = 'store_manager'
  ) THEN
    ALTER TYPE public.app_role ADD VALUE 'store_manager';
  END IF;
END $$;

-- ── 2. Enums ───────────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.sales_document_type AS ENUM (
    'quotation', 'proforma', 'tax_invoice', 'packing_list', 'delivery_note'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.sales_document_status AS ENUM (
    'draft', 'sent', 'accepted', 'converted', 'picked', 'shipped', 'delivered', 'cancelled', 'void'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.invoice_payment_terms AS ENUM ('cash', 'credit', 'partial');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.discount_rule_type AS ENUM ('bulk_percent', 'bulk_fixed', 'bonus_units');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 3. Invoice payment terms (cash / credit / partial) ─────────────────────
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS payment_terms public.invoice_payment_terms NOT NULL DEFAULT 'credit';

COMMENT ON COLUMN public.invoices.payment_terms IS
  'Commercial terms: cash, credit, or partial — complements payment_status (paid/unpaid).';

-- ── 4. Warehouse (bins, reorder, stock-take) ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.warehouse_bins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  zone text,
  aisle text,
  shelf text,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sku_reorder_levels (
  sku_id uuid PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  min_qty_lsu numeric(18,4) NOT NULL DEFAULT 0,
  reorder_qty_lsu numeric(18,4) NOT NULL DEFAULT 0,
  lead_time_days int NOT NULL DEFAULT 7,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.physical_stock_takes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  take_number text NOT NULL UNIQUE,
  bin_id uuid REFERENCES public.warehouse_bins(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'posted', 'cancelled')),
  counted_by uuid REFERENCES public.profiles(id),
  counted_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.physical_stock_take_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_take_id uuid NOT NULL REFERENCES public.physical_stock_takes(id) ON DELETE CASCADE,
  sku_id uuid NOT NULL REFERENCES public.products(id),
  batch_id uuid,
  system_qty_lsu numeric(18,4) NOT NULL DEFAULT 0,
  counted_qty_lsu numeric(18,4) NOT NULL DEFAULT 0,
  variance_qty_lsu numeric(18,4) GENERATED ALWAYS AS (counted_qty_lsu - system_qty_lsu) STORED,
  notes text
);

-- ── 5. Stock batches (GxP + bin) ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.stock_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id uuid NOT NULL REFERENCES public.products(id),
  batch_number text NOT NULL,
  expiry_date date,
  received_at date NOT NULL DEFAULT CURRENT_DATE,
  units_on_hand_lsu numeric(18,4) NOT NULL DEFAULT 0,
  bin_id uuid REFERENCES public.warehouse_bins(id),
  gtin text,
  serial_number text,
  requires_cold_chain boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'quarantine', 'depleted', 'recalled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sku_id, batch_number)
);

-- When stock_batches already exists (pharma multicurrency ledger), add wholesale columns
-- before indexes/RPCs that reference received_at, units_on_hand_lsu, and id.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'stock_batches'
  ) THEN
    RETURN;
  END IF;

  -- Legacy table uses batch_id as PK; wholesale code expects id for FKs.
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'batch_id'
  ) THEN
    ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS id uuid;
    UPDATE public.stock_batches SET id = batch_id WHERE id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS stock_batches_id_uidx ON public.stock_batches (id);
  END IF;

  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS batch_number text;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS received_at date;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS units_on_hand_lsu numeric(18, 4);
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS bin_id uuid;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS gtin text;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS serial_number text;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS requires_cold_chain boolean DEFAULT false;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS status text;

  UPDATE public.stock_batches sb
  SET
    received_at = COALESCE(sb.received_at, sb.created_at::date, CURRENT_DATE)
  WHERE sb.received_at IS NULL;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'batch_id'
  ) THEN
    EXECUTE $q$
      UPDATE public.stock_batches sb
      SET batch_number = COALESCE(
        sb.batch_number,
        'B-' || substr(COALESCE(sb.id, sb.batch_id)::text, 1, 8)
      )
      WHERE sb.batch_number IS NULL
    $q$;
  ELSE
    UPDATE public.stock_batches sb
    SET batch_number = COALESCE(sb.batch_number, 'B-' || substr(sb.id::text, 1, 8))
    WHERE sb.batch_number IS NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'quarantine_status'
  ) THEN
    EXECUTE $q$
      UPDATE public.stock_batches sb
      SET status = COALESCE(
        sb.status,
        CASE
          WHEN sb.quarantine_status IN ('active', 'released') THEN 'available'
          WHEN sb.quarantine_status = 'quarantine' THEN 'quarantine'
          WHEN sb.quarantine_status = 'blocked' THEN 'recalled'
          ELSE 'available'
        END
      )
      WHERE sb.status IS NULL
    $q$;
  ELSE
    UPDATE public.stock_batches SET status = COALESCE(status, 'available') WHERE status IS NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'units_remaining'
  ) THEN
    EXECUTE $q$
      UPDATE public.stock_batches sb
      SET units_on_hand_lsu = COALESCE(
        NULLIF(sb.units_on_hand_lsu, 0),
        sb.units_remaining,
        sb.total_units,
        0
      )
      WHERE sb.units_on_hand_lsu IS NULL
         OR (sb.units_on_hand_lsu = 0 AND COALESCE(sb.units_remaining, sb.total_units, 0) > 0)
    $q$;
  ELSE
    UPDATE public.stock_batches SET units_on_hand_lsu = COALESCE(units_on_hand_lsu, 0)
    WHERE units_on_hand_lsu IS NULL;
  END IF;

  -- Keep id and batch_id aligned on new rows (legacy PK is batch_id).
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'batch_id'
  ) THEN
    DROP TRIGGER IF EXISTS trg_stock_batches_sync_id ON public.stock_batches;
    CREATE OR REPLACE FUNCTION public.trg_stock_batches_sync_id()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $fn$
    BEGIN
      IF NEW.id IS NULL AND NEW.batch_id IS NOT NULL THEN
        NEW.id := NEW.batch_id;
      ELSIF NEW.batch_id IS NULL AND NEW.id IS NOT NULL THEN
        NEW.batch_id := NEW.id;
      END IF;
      RETURN NEW;
    END;
    $fn$;
    CREATE TRIGGER trg_stock_batches_sync_id
      BEFORE INSERT OR UPDATE ON public.stock_batches
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_stock_batches_sync_id();
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'stock_batches'
      AND column_name = 'received_at'
  ) THEN
    EXECUTE $idx$
      CREATE INDEX IF NOT EXISTS stock_batches_fefo_idx
        ON public.stock_batches (sku_id, expiry_date NULLS LAST, received_at)
    $idx$;
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'stock_batches'
      AND column_name = 'created_at'
  ) THEN
    EXECUTE $idx$
      CREATE INDEX IF NOT EXISTS stock_batches_fefo_idx
        ON public.stock_batches (sku_id, expiry_date NULLS LAST, created_at)
    $idx$;
  END IF;
END $$;

-- ── 6. Discounting engine ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.discount_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  rule_type public.discount_rule_type NOT NULL,
  sku_id uuid REFERENCES public.products(id),
  min_qty_lsu numeric(18,4),
  discount_percent numeric(8,4),
  discount_amount numeric(18,4),
  buy_qty_lsu numeric(18,4),
  bonus_qty_lsu numeric(18,4),
  is_active boolean NOT NULL DEFAULT true,
  valid_from date,
  valid_to date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoice_line_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  sku_id uuid NOT NULL REFERENCES public.products(id),
  quantity numeric(18,4) NOT NULL DEFAULT 1,
  sell_uom_code text,
  unit_price numeric(18,4) NOT NULL DEFAULT 0,
  line_discount_percent numeric(8,4) NOT NULL DEFAULT 0,
  line_discount_amount numeric(18,4) NOT NULL DEFAULT 0,
  bonus_qty_lsu numeric(18,4) NOT NULL DEFAULT 0,
  discount_rule_id uuid REFERENCES public.discount_rules(id),
  line_total numeric(18,4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invoice_stock_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_line_id uuid NOT NULL REFERENCES public.invoice_line_items(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES public.stock_batches(id),
  quantity_lsu numeric(18,4) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ── 7. Sales document pipeline (unified chain) ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.sales_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_type public.sales_document_type NOT NULL,
  document_number text NOT NULL,
  status public.sales_document_status NOT NULL DEFAULT 'draft',
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  parent_document_id uuid REFERENCES public.sales_documents(id),
  invoice_id uuid REFERENCES public.invoices(id),
  quotation_id uuid,
  proforma_id uuid,
  packing_list_id uuid,
  delivery_date date,
  warehouse_notes text,
  created_by uuid REFERENCES public.profiles(id),
  assigned_rep_id uuid REFERENCES public.profiles(id),
  currency text NOT NULL DEFAULT 'USD',
  subtotal numeric(18,4) NOT NULL DEFAULT 0,
  discount_total numeric(18,4) NOT NULL DEFAULT 0,
  total_amount numeric(18,4) NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_type, document_number)
);

CREATE TABLE IF NOT EXISTS public.sales_document_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.sales_documents(id) ON DELETE CASCADE,
  line_no int NOT NULL DEFAULT 1,
  sku_id uuid NOT NULL REFERENCES public.products(id),
  batch_id uuid REFERENCES public.stock_batches(id),
  quantity_lsu numeric(18,4) NOT NULL,
  sell_uom_code text,
  unit_price numeric(18,4) NOT NULL DEFAULT 0,
  line_discount_percent numeric(8,4) NOT NULL DEFAULT 0,
  bonus_qty_lsu numeric(18,4) NOT NULL DEFAULT 0,
  pick_bin_code text,
  pick_carton_label text,
  fefo_rank int,
  notes text
);

-- ── 8. Rep cash: targets + custody mirror view ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.rep_daily_collection_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rep_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  target_date date NOT NULL DEFAULT CURRENT_DATE,
  target_usd numeric(18,4) NOT NULL DEFAULT 0,
  target_ssp numeric(18,4) NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rep_profile_id, target_date)
);

CREATE OR REPLACE VIEW public.v_cash_in_custody AS
SELECT
  p.id AS rep_profile_id,
  p.full_name,
  p.email,
  p.app_role,
  COALESCE(SUM(cb.balance) FILTER (WHERE cb.currency = 'USD'), 0) AS custody_usd,
  COALESCE(SUM(cb.balance) FILTER (WHERE cb.currency = 'SSP'), 0) AS custody_ssp,
  COALESCE(SUM(cb.balance) FILTER (WHERE cb.currency = 'USD'), 0)
    + COALESCE(
      SUM(cb.balance) FILTER (WHERE cb.currency = 'SSP') / NULLIF(
        (SELECT rate FROM public.forex_rates ORDER BY effective_date DESC NULLS LAST LIMIT 1), 0
      ),
      0
    ) AS custody_usd_equiv
FROM public.profiles p
LEFT JOIN public.custody_balances cb ON cb.profile_id = p.id
WHERE p.app_role IN (
  'sales_representative', 'marketing_representative', 'wholesale_manager', 'cashier'
)
  AND p.status = 'active'
GROUP BY p.id, p.full_name, p.email, p.app_role;

-- ── 9. FEFO packing list generator ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.generate_fefo_packing_lines(p_document_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc public.sales_documents%ROWTYPE;
  v_source_id uuid;
  v_line record;
  v_batch record;
  v_remaining numeric;
  v_alloc numeric;
  v_rank int := 0;
BEGIN
  SELECT * INTO v_doc FROM public.sales_documents WHERE id = p_document_id;
  IF NOT FOUND OR v_doc.document_type <> 'packing_list' THEN
    RAISE EXCEPTION 'Document % is not a packing_list', p_document_id;
  END IF;

  v_source_id := COALESCE(v_doc.parent_document_id, p_document_id);

  DELETE FROM public.sales_document_lines WHERE document_id = p_document_id;

  FOR v_line IN
    SELECT l.sku_id, SUM(l.quantity_lsu) AS qty
    FROM public.sales_document_lines l
    WHERE l.document_id = v_source_id
    GROUP BY l.sku_id
  LOOP
    v_remaining := v_line.qty;
    FOR v_batch IN
      SELECT b.*, wb.code AS bin_code
      FROM public.stock_batches b
      LEFT JOIN public.warehouse_bins wb ON wb.id = b.bin_id
      WHERE b.sku_id = v_line.sku_id
        AND b.status = 'available'
        AND b.units_on_hand_lsu > 0
      ORDER BY b.expiry_date ASC NULLS LAST, b.received_at ASC
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_alloc := LEAST(v_remaining, v_batch.units_on_hand_lsu);
      v_rank := v_rank + 1;
      INSERT INTO public.sales_document_lines (
        document_id, line_no, sku_id, batch_id, quantity_lsu,
        pick_bin_code, pick_carton_label, fefo_rank, notes
      ) VALUES (
        p_document_id, v_rank, v_line.sku_id, v_batch.id, v_alloc,
        v_batch.bin_code, v_batch.batch_number, v_rank,
        'FEFO pick'
      );
      v_remaining := v_remaining - v_alloc;
    END LOOP;
  END LOOP;

  UPDATE public.sales_documents SET status = 'picked', updated_at = now() WHERE id = p_document_id;

  RETURN jsonb_build_object('lines_created', v_rank, 'document_id', p_document_id);
END;
$$;

-- ── 10. Wholesale dashboard overview RPC ─────────────────────────────────────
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
    'unreconciled_cash', v_unreconciled
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_wholesale_dashboard_overview(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_fefo_packing_lines(uuid) TO authenticated;

ALTER TABLE public.warehouse_bins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sku_reorder_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physical_stock_takes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.physical_stock_take_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discount_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_document_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rep_daily_collection_targets ENABLE ROW LEVEL SECURITY;

-- Broad authenticated policies (tighten per org policy later)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'warehouse_bins', 'sku_reorder_levels', 'physical_stock_takes', 'physical_stock_take_lines',
    'stock_batches', 'discount_rules', 'sales_documents', 'sales_document_lines',
    'rep_daily_collection_targets'
  ]
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS authenticated_all ON public.%I; CREATE POLICY authenticated_all ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
      t, t
    );
  END LOOP;
END $$;
