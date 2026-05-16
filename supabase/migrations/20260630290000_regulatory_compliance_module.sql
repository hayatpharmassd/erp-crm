-- Internal Regulatory & Compliance — single source of regulatory truth (DFCA / CTD / CoA).

-- ── Product regulatory fields ─────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE public.regulatory_product_status AS ENUM (
    'notification_pending',
    'authorized_for_import',
    'seized_recalled'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS regulatory_status public.regulatory_product_status
    NOT NULL DEFAULT 'notification_pending',
  ADD COLUMN IF NOT EXISTS country_of_origin text,
  ADD COLUMN IF NOT EXISTS strength_label text;

COMMENT ON COLUMN public.products.regulatory_status IS
  'DFCA-facing import authorization state for SKU.';
COMMENT ON COLUMN public.products.strength_label IS
  'Displayed strength (e.g. 500mg) for verification forms.';

-- ── Dossier + CTD vault ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.regulatory_dossiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products (id),
  dossier_code text NOT NULL,
  submission_started_at date,
  last_submission_at date,
  target_authority text NOT NULL DEFAULT 'DFCA',
  internal_owner uuid REFERENCES public.profiles (id),
  status text NOT NULL DEFAULT 'in_preparation'
    CHECK (status IN ('in_preparation', 'submitted', 'query_response', 'authorized', 'rejected', 'withdrawn')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id)
);

CREATE INDEX IF NOT EXISTS regulatory_dossiers_product_idx ON public.regulatory_dossiers (product_id);

CREATE TABLE IF NOT EXISTS public.regulatory_ctd_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.regulatory_dossiers (id) ON DELETE CASCADE,
  ctd_module smallint NOT NULL CHECK (ctd_module BETWEEN 1 AND 5),
  document_title text NOT NULL,
  document_type text,
  storage_path text,
  version_label text,
  uploaded_by uuid REFERENCES public.profiles (id),
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS regulatory_ctd_dossier_module_idx
  ON public.regulatory_ctd_documents (dossier_id, ctd_module);

CREATE TABLE IF NOT EXISTS public.regulatory_product_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL UNIQUE REFERENCES public.regulatory_dossiers (id) ON DELETE CASCADE,
  notification_number text,
  manufacturer_name text NOT NULL,
  manufacturer_address text,
  manufacturer_country text,
  local_agent_name text,
  local_agent_license text,
  local_agent_contact text,
  sdra_registrations jsonb NOT NULL DEFAULT '[]'::jsonb,
  submitted_at date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.regulatory_product_notifications.sdra_registrations IS
  'Array of {country, authority, registration_no, status, registered_at}.';

-- ── Batch CoA + MA vault ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.regulatory_batch_documents (
  stock_batch_id uuid PRIMARY KEY,
  coa_storage_path text,
  coa_file_name text,
  coa_verified_at timestamptz,
  ma_storage_path text,
  ma_file_name text,
  ma_verified_at timestamptz,
  verified_by uuid REFERENCES public.profiles (id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.regulatory_batch_documents IS
  'Certificate of Analysis + Marketing Authorization per inventory batch (canonical stock_batches.id).';

-- ── Landed cost shipment metadata (verification header) ───────────────────────
ALTER TABLE public.landed_cost_shipments
  ADD COLUMN IF NOT EXISTS shipment_reference text,
  ADD COLUMN IF NOT EXISTS supplier_name text,
  ADD COLUMN IF NOT EXISTS arrival_port text,
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'draft'
    CHECK (verification_status IN ('draft', 'generated', 'submitted', 'approved'));

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE public.regulatory_dossiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regulatory_ctd_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regulatory_product_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regulatory_batch_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "regulatory_dossiers_staff" ON public.regulatory_dossiers
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager', 'operations_manager'
  ));

CREATE POLICY "regulatory_ctd_staff" ON public.regulatory_ctd_documents
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager', 'operations_manager'
  ));

CREATE POLICY "regulatory_notifications_staff" ON public.regulatory_product_notifications
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager', 'operations_manager'
  ));

CREATE POLICY "regulatory_batch_docs_staff" ON public.regulatory_batch_documents
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager', 'operations_manager'
  ));

-- ── Resolve canonical batch id ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._stock_batch_canonical_id(p_batch uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT id FROM public.stock_batches WHERE id = p_batch LIMIT 1),
    (SELECT id FROM public.stock_batches WHERE batch_id = p_batch LIMIT 1),
    p_batch
  );
$$;

-- ── Verification lines from landed cost shipment ──────────────────────────────
CREATE OR REPLACE FUNCTION public.get_verification_import_lines(p_shipment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ship public.landed_cost_shipments%ROWTYPE;
  v_lines jsonb;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO v_ship FROM public.landed_cost_shipments WHERE id = p_shipment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shipment not found'; END IF;

  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.line_no), '[]'::jsonb)
  INTO v_lines
  FROM (
    SELECT
      row_number() OVER (ORDER BY p.brand_name, sb.batch_number)::int AS line_no,
      coalesce(nullif(trim(p.generic_name), ''), '—') AS generic_name,
      p.brand_name,
      coalesce(
        nullif(trim(p.strength_label), ''),
        nullif(trim(p.active_ingredients), ''),
        nullif(trim(p.dosage_form), ''),
        '—'
      ) AS strength,
      round(coalesce(sb.units_on_hand_lsu, sb.units_remaining, sb.total_units, 0)::numeric, 2) AS quantity,
      coalesce(sb.batch_number, 'B-' || substr(coalesce(sb.id, sb.batch_id)::text, 1, 8)) AS batch_no,
      sb.expiry_date,
      coalesce(nullif(trim(p.country_of_origin), ''), nullif(trim(pn.manufacturer_country), ''), '—') AS country_of_origin,
      p.regulatory_status::text AS regulatory_status,
      public._stock_batch_canonical_id(coalesce(sb.id, sb.batch_id)) AS stock_batch_id,
      p.id AS product_id
    FROM public.landed_cost_shipment_batches lb
    JOIN public.stock_batches sb ON sb.batch_id = lb.batch_id OR sb.id = lb.batch_id
    JOIN public.products p ON p.id = sb.sku_id
    LEFT JOIN public.regulatory_dossiers rd ON rd.product_id = p.id
    LEFT JOIN public.regulatory_product_notifications pn ON pn.dossier_id = rd.id
    WHERE lb.shipment_id = p_shipment_id
  ) x;

  RETURN jsonb_build_object(
    'shipment_id', v_ship.id,
    'shipment_reference', coalesce(v_ship.shipment_reference, 'LCS-' || substr(v_ship.id::text, 1, 8)),
    'supplier_name', v_ship.supplier_name,
    'arrival_port', v_ship.arrival_port,
    'freight_total', v_ship.freight_total,
    'customs_total', v_ship.customs_total,
    'clearing_fees', v_ship.clearing_fees,
    'verification_status', v_ship.verification_status,
    'created_at', v_ship.created_at,
    'lines', v_lines
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_landed_cost_shipments_for_verification()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  RETURN (
    SELECT coalesce(jsonb_agg(row_to_json(s)::jsonb ORDER BY s.created_at DESC), '[]'::jsonb)
    FROM (
      SELECT
        lcs.id,
        coalesce(lcs.shipment_reference, 'LCS-' || substr(lcs.id::text, 1, 8)) AS shipment_reference,
        lcs.supplier_name,
        lcs.verification_status,
        lcs.created_at,
        (SELECT count(*)::int FROM public.landed_cost_shipment_batches lb WHERE lb.shipment_id = lcs.id) AS batch_count
      FROM public.landed_cost_shipments lcs
      ORDER BY lcs.created_at DESC
      LIMIT 100
    ) s
  );
END;
$$;

-- ── Dossier dashboard ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_regulatory_dossier_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dossiers jsonb;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(d)::jsonb ORDER BY d.days_since_application DESC NULLS LAST), '[]'::jsonb)
  INTO v_dossiers
  FROM (
    SELECT
      rd.id AS dossier_id,
      rd.dossier_code,
      rd.product_id,
      p.brand_name,
      p.generic_name,
      p.regulatory_status::text AS regulatory_status,
      rd.status AS dossier_status,
      rd.submission_started_at,
      rd.last_submission_at,
      CASE
        WHEN rd.submission_started_at IS NOT NULL
        THEN (CURRENT_DATE - rd.submission_started_at)
        ELSE NULL
      END AS days_since_application,
      pn.notification_number,
      pn.manufacturer_name,
      (
        SELECT jsonb_object_agg(ctd_module::text, doc_count)
        FROM (
          SELECT c.ctd_module, count(*)::int AS doc_count
          FROM public.regulatory_ctd_documents c
          WHERE c.dossier_id = rd.id
          GROUP BY c.ctd_module
        ) m
      ) AS ctd_module_counts,
      coalesce(pn.sdra_registrations, '[]'::jsonb) AS sdra_registrations
    FROM public.regulatory_dossiers rd
    JOIN public.products p ON p.id = rd.product_id
    LEFT JOIN public.regulatory_product_notifications pn ON pn.dossier_id = rd.id
  ) d;

  RETURN jsonb_build_object('dossiers', v_dossiers, 'as_of', now());
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_regulatory_product_notification(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dossier_id uuid;
  v_product_id uuid;
  v_notification_id uuid;
BEGIN
  IF public.get_app_role() NOT IN ('admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  v_product_id := (p_payload->>'product_id')::uuid;
  IF v_product_id IS NULL THEN RAISE EXCEPTION 'product_id required'; END IF;

  INSERT INTO public.regulatory_dossiers (
    product_id, dossier_code, submission_started_at, last_submission_at, status
  ) VALUES (
    v_product_id,
    coalesce(p_payload->>'dossier_code', 'DOS-' || upper(substr(md5(v_product_id::text), 1, 8))),
    (p_payload->>'submission_started_at')::date,
    (p_payload->>'last_submission_at')::date,
    coalesce(p_payload->>'dossier_status', 'in_preparation')
  )
  ON CONFLICT (product_id) DO UPDATE SET
    submission_started_at = coalesce(excluded.submission_started_at, regulatory_dossiers.submission_started_at),
    last_submission_at = coalesce(excluded.last_submission_at, regulatory_dossiers.last_submission_at),
    status = coalesce(excluded.status, regulatory_dossiers.status),
    updated_at = now()
  RETURNING id INTO v_dossier_id;

  INSERT INTO public.regulatory_product_notifications (
    dossier_id, notification_number, manufacturer_name, manufacturer_address,
    manufacturer_country, local_agent_name, local_agent_license, local_agent_contact,
    sdra_registrations, submitted_at
  ) VALUES (
    v_dossier_id,
    p_payload->>'notification_number',
    coalesce(p_payload->>'manufacturer_name', 'TBD'),
    p_payload->>'manufacturer_address',
    p_payload->>'manufacturer_country',
    p_payload->>'local_agent_name',
    p_payload->>'local_agent_license',
    p_payload->>'local_agent_contact',
    coalesce(p_payload->'sdra_registrations', '[]'::jsonb),
    (p_payload->>'submitted_at')::date
  )
  ON CONFLICT (dossier_id) DO UPDATE SET
    notification_number = excluded.notification_number,
    manufacturer_name = excluded.manufacturer_name,
    manufacturer_address = excluded.manufacturer_address,
    manufacturer_country = excluded.manufacturer_country,
    local_agent_name = excluded.local_agent_name,
    local_agent_license = excluded.local_agent_license,
    local_agent_contact = excluded.local_agent_contact,
    sdra_registrations = excluded.sdra_registrations,
    submitted_at = excluded.submitted_at,
    updated_at = now()
  RETURNING id INTO v_notification_id;

  IF p_payload->>'regulatory_status' IS NOT NULL THEN
    UPDATE public.products
    SET regulatory_status = (p_payload->>'regulatory_status')::public.regulatory_product_status
    WHERE id = v_product_id;
  END IF;

  RETURN jsonb_build_object('dossier_id', v_dossier_id, 'notification_id', v_notification_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_regulatory_ctd_document(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF public.get_app_role() NOT IN ('admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  INSERT INTO public.regulatory_ctd_documents (
    dossier_id, ctd_module, document_title, document_type, storage_path, version_label, uploaded_by
  ) VALUES (
    (p_payload->>'dossier_id')::uuid,
    (p_payload->>'ctd_module')::smallint,
    coalesce(p_payload->>'document_title', 'Untitled'),
    p_payload->>'document_type',
    p_payload->>'storage_path',
    p_payload->>'version_label',
    auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('document_id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_regulatory_batch_documents(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batch_id uuid;
BEGIN
  IF public.get_app_role() NOT IN ('admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  v_batch_id := public._stock_batch_canonical_id((p_payload->>'stock_batch_id')::uuid);

  INSERT INTO public.regulatory_batch_documents (
    stock_batch_id, coa_storage_path, coa_file_name, coa_verified_at,
    ma_storage_path, ma_file_name, ma_verified_at, verified_by, notes
  ) VALUES (
    v_batch_id,
    p_payload->>'coa_storage_path',
    p_payload->>'coa_file_name',
    CASE WHEN coalesce((p_payload->>'coa_verified')::boolean, false) THEN now() ELSE NULL END,
    p_payload->>'ma_storage_path',
    p_payload->>'ma_file_name',
    CASE WHEN coalesce((p_payload->>'ma_verified')::boolean, false) THEN now() ELSE NULL END,
    auth.uid(),
    p_payload->>'notes'
  )
  ON CONFLICT (stock_batch_id) DO UPDATE SET
    coa_storage_path = coalesce(excluded.coa_storage_path, regulatory_batch_documents.coa_storage_path),
    coa_file_name = coalesce(excluded.coa_file_name, regulatory_batch_documents.coa_file_name),
    coa_verified_at = CASE
      WHEN (p_payload->>'coa_verified')::boolean IS TRUE THEN now()
      ELSE regulatory_batch_documents.coa_verified_at
    END,
    ma_storage_path = coalesce(excluded.ma_storage_path, regulatory_batch_documents.ma_storage_path),
    ma_file_name = coalesce(excluded.ma_file_name, regulatory_batch_documents.ma_file_name),
    ma_verified_at = CASE
      WHEN (p_payload->>'ma_verified')::boolean IS TRUE THEN now()
      ELSE regulatory_batch_documents.ma_verified_at
    END,
    verified_by = auth.uid(),
    notes = coalesce(excluded.notes, regulatory_batch_documents.notes),
    updated_at = now();

  RETURN jsonb_build_object('stock_batch_id', v_batch_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_regulatory_coa_vault()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_batches jsonb;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(b)::jsonb ORDER BY b.expiry_date NULLS LAST), '[]'::jsonb)
  INTO v_batches
  FROM (
    SELECT
      public._stock_batch_canonical_id(coalesce(sb.id, sb.batch_id)) AS stock_batch_id,
      coalesce(sb.batch_number, '—') AS batch_number,
      sb.expiry_date,
      coalesce(sb.units_on_hand_lsu, sb.units_remaining, 0) AS quantity_lsu,
      p.id AS product_id,
      p.brand_name,
      p.generic_name,
      p.regulatory_status::text AS regulatory_status,
      rbd.coa_storage_path,
      rbd.coa_file_name,
      (rbd.coa_verified_at IS NOT NULL) AS coa_on_file,
      rbd.ma_storage_path,
      rbd.ma_file_name,
      (rbd.ma_verified_at IS NOT NULL) AS ma_on_file
    FROM public.stock_batches sb
    JOIN public.products p ON p.id = sb.sku_id
    LEFT JOIN public.regulatory_batch_documents rbd
      ON rbd.stock_batch_id = public._stock_batch_canonical_id(coalesce(sb.id, sb.batch_id))
    WHERE coalesce(sb.status, 'available') NOT IN ('depleted')
      AND coalesce(sb.units_on_hand_lsu, sb.units_remaining, sb.total_units, 0) > 0
  ) b;

  RETURN jsonb_build_object('batches', v_batches);
END;
$$;

-- DFCA mirror — aggregated regulator-facing snapshot
CREATE OR REPLACE FUNCTION public.get_dfca_mirror_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_products jsonb;
  v_batches jsonb;
  v_submissions jsonb;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(p)::jsonb ORDER BY p.brand_name), '[]'::jsonb)
  INTO v_products
  FROM (
    SELECT id, brand_name, generic_name, regulatory_status::text AS regulatory_status,
           country_of_origin, strength_label
    FROM public.products
    WHERE deleted_at IS NULL AND is_active IS TRUE
  ) p;

  SELECT coalesce(jsonb_agg(row_to_json(b)::jsonb), '[]'::jsonb)
  INTO v_batches
  FROM (
    SELECT
      public._stock_batch_canonical_id(coalesce(sb.id, sb.batch_id)) AS stock_batch_id,
      p.brand_name,
      sb.batch_number,
      sb.expiry_date,
      p.regulatory_status::text AS regulatory_status,
      rbd.coa_verified_at IS NOT NULL AS coa_verified,
      rbd.ma_verified_at IS NOT NULL AS ma_verified
    FROM public.stock_batches sb
    JOIN public.products p ON p.id = sb.sku_id
    LEFT JOIN public.regulatory_batch_documents rbd
      ON rbd.stock_batch_id = public._stock_batch_canonical_id(coalesce(sb.id, sb.batch_id))
    WHERE coalesce(sb.units_on_hand_lsu, sb.units_remaining, 0) > 0
    LIMIT 500
  ) b;

  SELECT coalesce(jsonb_agg(row_to_json(s)::jsonb ORDER BY s.days_since_application DESC NULLS LAST), '[]'::jsonb)
  INTO v_submissions
  FROM (
    SELECT
      rd.dossier_code,
      p.brand_name,
      pn.manufacturer_name,
      pn.manufacturer_country,
      rd.submission_started_at,
      (CURRENT_DATE - rd.submission_started_at) AS days_since_application,
      rd.status,
      pn.notification_number
    FROM public.regulatory_dossiers rd
    JOIN public.products p ON p.id = rd.product_id
    LEFT JOIN public.regulatory_product_notifications pn ON pn.dossier_id = rd.id
    WHERE rd.submission_started_at IS NOT NULL
  ) s;

  RETURN jsonb_build_object(
    'as_of', now(),
    'summary', jsonb_build_object(
      'products_total', jsonb_array_length(v_products),
      'authorized_count', (
        SELECT count(*)::int FROM public.products
        WHERE regulatory_status = 'authorized_for_import' AND deleted_at IS NULL
      ),
      'pending_notification_count', (
        SELECT count(*)::int FROM public.products
        WHERE regulatory_status = 'notification_pending' AND deleted_at IS NULL
      ),
      'seized_recalled_count', (
        SELECT count(*)::int FROM public.products
        WHERE regulatory_status = 'seized_recalled' AND deleted_at IS NULL
      ),
      'submissions_over_180_days', (
        SELECT count(*)::int FROM public.regulatory_dossiers
        WHERE submission_started_at IS NOT NULL
          AND (CURRENT_DATE - submission_started_at) > 180
          AND status NOT IN ('authorized', 'withdrawn')
      )
    ),
    'products', v_products,
    'active_batches', v_batches,
    'submission_timeline', v_submissions
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_verification_import_lines(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_landed_cost_shipments_for_verification() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_regulatory_dossier_dashboard() TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_regulatory_product_notification(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_regulatory_ctd_document(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_regulatory_batch_documents(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_regulatory_coa_vault() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dfca_mirror_snapshot() TO authenticated;

-- Expose regulatory status on live inventory SKUs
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
      p.regulatory_status::text AS regulatory_status,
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
    GROUP BY p.id, p.brand_name, p.regulatory_status, p.atc_code, p.generic_name, p.units_per_pack
    ORDER BY p.brand_name
    LIMIT 500
  ) x;

  RETURN jsonb_build_object('summary', v_summary, 'products', v_products);
END;
$$;
