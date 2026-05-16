-- GDP-compliant manifest & logistics layer + fleet cold-chain qualification.

-- ── Task 1: GDP fleet upgrade ─────────────────────────────────────────────────
ALTER TABLE public.fleet_vehicles
  ADD COLUMN IF NOT EXISTS is_refrigerated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_calibration_date date,
  ADD COLUMN IF NOT EXISTS data_logger_id text;

COMMENT ON COLUMN public.fleet_vehicles.is_refrigerated IS
  'Qualified for cold-chain distribution (2–8°C capable).';
COMMENT ON COLUMN public.fleet_vehicles.last_calibration_date IS
  'Data logger / reefer calibration due or last completed date.';
COMMENT ON COLUMN public.fleet_vehicles.data_logger_id IS
  'GDP temperature logger asset ID on vehicle.';

-- ── Route fridge logs: min/max °C (GDP) ───────────────────────────────────────
ALTER TABLE public.route_refrigeration_logs
  ADD COLUMN IF NOT EXISTS min_temp_celsius numeric(5, 2),
  ADD COLUMN IF NOT EXISTS max_temp_celsius numeric(5, 2);

COMMENT ON COLUMN public.route_refrigeration_logs.min_temp_celsius IS 'GDP: minimum recorded chain temp °C.';
COMMENT ON COLUMN public.route_refrigeration_logs.max_temp_celsius IS 'GDP: maximum recorded chain temp °C.';

-- Backfill compliant flag from temps when present
UPDATE public.route_refrigeration_logs
SET temperature_chain_compliant = (
  min_temp_celsius IS NOT NULL
  AND max_temp_celsius IS NOT NULL
  AND min_temp_celsius >= 2
  AND max_temp_celsius <= 8
)
WHERE min_temp_celsius IS NOT NULL OR max_temp_celsius IS NOT NULL;

-- ── Manifest & dispatch ───────────────────────────────────────────────────────
DO $$
BEGIN
  CREATE TYPE public.manifest_status AS ENUM (
    'draft', 'dispatched', 'in_transit', 'completed', 'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  CREATE TYPE public.manifest_stop_status AS ENUM (
    'pending', 'delivered', 'failed', 'skipped'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.dispatch_manifests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_number text NOT NULL,
  vehicle_id uuid NOT NULL REFERENCES public.fleet_vehicles(id),
  driver_profile_id uuid NOT NULL REFERENCES public.profiles(id),
  status public.manifest_status NOT NULL DEFAULT 'draft',
  departed_at timestamptz,
  arrival_expected_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (manifest_number)
);

CREATE TABLE IF NOT EXISTS public.manifest_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid NOT NULL REFERENCES public.dispatch_manifests(id) ON DELETE CASCADE,
  sales_document_id uuid NOT NULL REFERENCES public.sales_documents(id),
  sequence_no int NOT NULL DEFAULT 1,
  status public.manifest_stop_status NOT NULL DEFAULT 'pending',
  recipient_name text,
  delivery_temp_celsius numeric(5, 2),
  delivered_at timestamptz,
  pod_confirmed_by uuid REFERENCES public.profiles(id),
  pod_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (manifest_id, sequence_no)
);

CREATE UNIQUE INDEX IF NOT EXISTS manifest_stops_open_document_uidx
  ON public.manifest_stops (sales_document_id)
  WHERE status IN ('pending');

CREATE INDEX IF NOT EXISTS dispatch_manifests_status_idx
  ON public.dispatch_manifests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS manifest_stops_manifest_idx
  ON public.manifest_stops (manifest_id, sequence_no);

ALTER TABLE public.dispatch_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manifest_stops ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dispatch_manifests_auth ON public.dispatch_manifests;
CREATE POLICY dispatch_manifests_auth ON public.dispatch_manifests
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS manifest_stops_auth ON public.manifest_stops;
CREATE POLICY manifest_stops_auth ON public.manifest_stops
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- ── Cold-chain check on packing list document ───────────────────────────────
CREATE OR REPLACE FUNCTION public.sales_document_requires_cold_chain(p_document_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.sales_document_lines l
    JOIN public.products p ON p.id = l.sku_id
    LEFT JOIN public.stock_batches b ON b.id = l.batch_id
    WHERE l.document_id = p_document_id
      AND (
        p.storage_condition = 'cold_chain'
        OR COALESCE(b.requires_cold_chain, false)
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.sales_document_requires_cold_chain(uuid) TO authenticated;

-- ── Assign packing list to manifest (GDP vehicle gate) ───────────────────────
CREATE OR REPLACE FUNCTION public.assign_manifest_stop(
  p_manifest_id uuid,
  p_sales_document_id uuid,
  p_sequence_no int DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_manifest public.dispatch_manifests%ROWTYPE;
  v_doc public.sales_documents%ROWTYPE;
  v_vehicle public.fleet_vehicles%ROWTYPE;
  v_seq int;
  v_stop_id uuid;
  v_cold boolean;
BEGIN
  SELECT * INTO v_manifest FROM public.dispatch_manifests WHERE id = p_manifest_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manifest not found';
  END IF;
  IF v_manifest.status NOT IN ('draft', 'dispatched') THEN
    RAISE EXCEPTION 'Manifest % is % — cannot add stops', v_manifest.manifest_number, v_manifest.status;
  END IF;

  SELECT * INTO v_doc FROM public.sales_documents WHERE id = p_sales_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sales document not found';
  END IF;
  IF v_doc.document_type <> 'packing_list' THEN
    RAISE EXCEPTION 'Only packing_list documents can be assigned to a manifest stop';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.manifest_stops ms
    JOIN public.dispatch_manifests m ON m.id = ms.manifest_id
    WHERE ms.sales_document_id = p_sales_document_id
      AND ms.status = 'pending'
      AND m.status NOT IN ('completed', 'cancelled')
  ) THEN
    RAISE EXCEPTION 'Packing list % is already on an open manifest', v_doc.document_number;
  END IF;

  SELECT * INTO v_vehicle FROM public.fleet_vehicles WHERE id = v_manifest.vehicle_id;
  v_cold := public.sales_document_requires_cold_chain(p_sales_document_id);

  IF v_cold AND NOT COALESCE(v_vehicle.is_refrigerated, false) THEN
    RAISE EXCEPTION
      'GDP_COLD_CHAIN_VIOLATION: Packing list % contains cold-chain product but vehicle % is not refrigerated-qualified.',
      v_doc.document_number, v_vehicle.label
      USING ERRCODE = 'P0001';
  END IF;

  IF v_vehicle.last_calibration_date IS NOT NULL
     AND v_vehicle.last_calibration_date < CURRENT_DATE
     AND v_cold THEN
    RAISE EXCEPTION
      'GDP_CALIBRATION_EXPIRED: Vehicle % calibration expired on %. Cannot dispatch cold-chain cargo.',
      v_vehicle.label, v_vehicle.last_calibration_date
      USING ERRCODE = 'P0001';
  END IF;

  v_seq := COALESCE(
    p_sequence_no,
    (SELECT COALESCE(MAX(sequence_no), 0) + 1 FROM public.manifest_stops WHERE manifest_id = p_manifest_id)
  );

  INSERT INTO public.manifest_stops (manifest_id, sales_document_id, sequence_no, status)
  VALUES (p_manifest_id, p_sales_document_id, v_seq, 'pending')
  RETURNING id INTO v_stop_id;

  RETURN jsonb_build_object(
    'stop_id', v_stop_id,
    'manifest_id', p_manifest_id,
    'sequence_no', v_seq,
    'requires_cold_chain', v_cold
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.assign_manifest_stop(uuid, uuid, int) TO authenticated;

-- ── Create manifest ───────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_dispatch_manifest(
  p_vehicle_id uuid,
  p_driver_profile_id uuid,
  p_manifest_number text DEFAULT NULL,
  p_arrival_expected_at timestamptz DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_num text;
BEGIN
  v_num := COALESCE(NULLIF(trim(p_manifest_number), ''), 'MF-' || to_char(now(), 'YYYYMMDD-HH24MI'));

  INSERT INTO public.dispatch_manifests (
    manifest_number, vehicle_id, driver_profile_id,
    arrival_expected_at, notes, created_by, status
  ) VALUES (
    v_num, p_vehicle_id, p_driver_profile_id,
    p_arrival_expected_at, p_notes, auth.uid(), 'draft'
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('manifest_id', v_id, 'manifest_number', v_num);
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_dispatch_manifest(uuid, uuid, text, timestamptz, text) TO authenticated;

-- ── Dispatch manifest (start trip) ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.dispatch_manifest_trip(p_manifest_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.dispatch_manifests
  SET status = 'in_transit', departed_at = COALESCE(departed_at, now()), updated_at = now()
  WHERE id = p_manifest_id AND status IN ('draft', 'dispatched');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manifest not found or not dispatchable';
  END IF;

  RETURN jsonb_build_object('manifest_id', p_manifest_id, 'status', 'in_transit');
END;
$$;

GRANT EXECUTE ON FUNCTION public.dispatch_manifest_trip(uuid) TO authenticated;

-- ── e-POD: confirm delivery at stop ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.confirm_manifest_stop_pod(
  p_stop_id uuid,
  p_recipient_name text,
  p_delivery_temp_celsius numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stop public.manifest_stops%ROWTYPE;
  v_manifest public.dispatch_manifests%ROWTYPE;
  v_cold boolean;
BEGIN
  SELECT * INTO v_stop FROM public.manifest_stops WHERE id = p_stop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Manifest stop not found';
  END IF;
  IF v_stop.status <> 'pending' THEN
    RAISE EXCEPTION 'Stop already %', v_stop.status;
  END IF;

  SELECT * INTO v_manifest FROM public.dispatch_manifests WHERE id = v_stop.manifest_id;
  IF v_manifest.driver_profile_id IS DISTINCT FROM auth.uid()
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid()
         AND p.app_role IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager', 'store_manager')
     ) THEN
    RAISE EXCEPTION 'Only assigned driver or logistics managers may confirm POD';
  END IF;

  IF NULLIF(trim(p_recipient_name), '') IS NULL THEN
    RAISE EXCEPTION 'Recipient name is required for proof of delivery';
  END IF;

  v_cold := public.sales_document_requires_cold_chain(v_stop.sales_document_id);

  IF v_cold AND p_delivery_temp_celsius IS NULL THEN
    RAISE EXCEPTION 'Temperature reading (°C) is required for cold-chain deliveries';
  END IF;

  IF v_cold AND (p_delivery_temp_celsius < 2 OR p_delivery_temp_celsius > 8) THEN
    RAISE EXCEPTION 'Cold-chain delivery temp % °C outside GDP range 2–8 °C', p_delivery_temp_celsius;
  END IF;

  UPDATE public.manifest_stops
  SET
    status = 'delivered',
    recipient_name = trim(p_recipient_name),
    delivery_temp_celsius = p_delivery_temp_celsius,
    delivered_at = now(),
    pod_confirmed_by = auth.uid(),
    updated_at = now()
  WHERE id = p_stop_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.manifest_stops
    WHERE manifest_id = v_stop.manifest_id AND status = 'pending'
  ) THEN
    UPDATE public.dispatch_manifests
    SET status = 'completed', completed_at = now(), updated_at = now()
    WHERE id = v_stop.manifest_id;
  END IF;

  RETURN jsonb_build_object(
    'stop_id', p_stop_id,
    'status', 'delivered',
    'requires_cold_chain', v_cold
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.confirm_manifest_stop_pod(uuid, text, numeric) TO authenticated;

-- ── Logistics dashboard payload ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_logistics_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ready jsonb;
  v_active jsonb;
  v_alerts jsonb;
BEGIN
  SELECT COALESCE(jsonb_agg(row_to_json(x) ORDER BY x.created_at DESC), '[]'::jsonb)
  INTO v_ready
  FROM (
    SELECT
      sd.id,
      sd.document_number,
      sd.document_type,
      sd.status,
      sd.total_amount,
      sd.created_at,
      c.name AS customer_name,
      public.sales_document_requires_cold_chain(sd.id) AS requires_cold_chain
    FROM public.sales_documents sd
    JOIN public.customers c ON c.id = sd.customer_id
    WHERE sd.document_type = 'packing_list'
      AND sd.status NOT IN ('cancelled', 'void')
      AND NOT EXISTS (
        SELECT 1 FROM public.manifest_stops ms
        JOIN public.dispatch_manifests m ON m.id = ms.manifest_id
        WHERE ms.sales_document_id = sd.id
          AND ms.status = 'pending'
          AND m.status NOT IN ('completed', 'cancelled')
      )
    ORDER BY sd.created_at DESC
    LIMIT 40
  ) x;

  SELECT COALESCE(jsonb_agg(row_to_json(y)), '[]'::jsonb)
  INTO v_active
  FROM (
    SELECT
      m.id,
      m.manifest_number,
      m.status,
      m.departed_at,
      m.arrival_expected_at,
      fv.label AS vehicle_label,
      fv.is_refrigerated,
      p.full_name AS driver_name,
      (SELECT count(*)::int FROM public.manifest_stops s WHERE s.manifest_id = m.id) AS stop_count,
      (SELECT count(*)::int FROM public.manifest_stops s WHERE s.manifest_id = m.id AND s.status = 'delivered') AS delivered_count
    FROM public.dispatch_manifests m
    JOIN public.fleet_vehicles fv ON fv.id = m.vehicle_id
    JOIN public.profiles p ON p.id = m.driver_profile_id
    WHERE m.status IN ('draft', 'dispatched', 'in_transit')
    ORDER BY m.updated_at DESC
    LIMIT 25
  ) y;

  SELECT COALESCE(jsonb_agg(row_to_json(z)), '[]'::jsonb)
  INTO v_alerts
  FROM (
    SELECT 'calibration_expired' AS alert_type, fv.id AS vehicle_id, fv.label,
      fv.last_calibration_date::text AS detail
    FROM public.fleet_vehicles fv
    WHERE fv.is_refrigerated = true
      AND fv.last_calibration_date IS NOT NULL
      AND fv.last_calibration_date < CURRENT_DATE
    UNION ALL
    SELECT 'calibration_due_soon', fv.id, fv.label,
      fv.last_calibration_date::text
    FROM public.fleet_vehicles fv
    WHERE fv.is_refrigerated = true
      AND fv.last_calibration_date IS NOT NULL
      AND fv.last_calibration_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
    UNION ALL
    SELECT 'missing_fridge_log', dr.id, dr.name,
      'No compliant 72h log on refrigerated route'
    FROM public.delivery_routes dr
    WHERE dr.requires_refrigeration_logging = true
      AND NOT EXISTS (
        SELECT 1 FROM public.route_refrigeration_logs rr
        WHERE rr.route_id = dr.id
          AND rr.log_date >= (CURRENT_DATE - interval '72 hours')
          AND (
            (rr.min_temp_celsius IS NOT NULL AND rr.max_temp_celsius IS NOT NULL
             AND rr.min_temp_celsius >= 2 AND rr.max_temp_celsius <= 8)
            OR rr.temperature_chain_compliant = true
          )
      )
  ) z;

  RETURN jsonb_build_object(
    'ready_for_dispatch', v_ready,
    'active_manifests', v_active,
    'compliance_alerts', v_alerts
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_logistics_dashboard() TO authenticated;

-- ── Refresh cold-chain compliance using min/max temps ───────────────────────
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
                  AND rr.log_date >= (CURRENT_DATE - interval '72 hours')
                  AND (
                    (rr.min_temp_celsius IS NOT NULL AND rr.max_temp_celsius IS NOT NULL
                     AND rr.min_temp_celsius >= 2 AND rr.max_temp_celsius <= 8)
                    OR rr.temperature_chain_compliant IS TRUE
                  )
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
