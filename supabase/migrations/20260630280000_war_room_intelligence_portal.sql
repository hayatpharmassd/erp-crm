-- War Room cluster sweep, portal provisioning helpers, Med-Points redemption.

-- ── Portal base URL (SMS + tracking links) ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_portal_base_url()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(
    nullif(trim(current_setting('app.portal_base_url', true)), ''),
    nullif(trim((SELECT modules_enabled->>'portal_base_url' FROM public.system_settings WHERE id = 1)), ''),
    'https://app.wholesale.local'
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_portal_base_url() TO authenticated, anon;

-- ── Geo distance (km) ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._geo_distance_km(
  p_lat1 double precision,
  p_lon1 double precision,
  p_lat2 double precision,
  p_lon2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT 6371.0 * 2 * asin(sqrt(greatest(0::double precision,
    power(sin(radians(p_lat2 - p_lat1) / 2), 2) +
    cos(radians(p_lat1)) * cos(radians(p_lat2)) *
    power(sin(radians(p_lon2 - p_lon1) / 2), 2)
  )));
$$;

-- ── Pending packing lists for cluster sweep ───────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_order_cluster_sweep()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_orders jsonb;
  v_clusters jsonb := '[]'::jsonb;
  v_seed record;
  v_member record;
  v_cluster_docs uuid[];
  v_cluster_value numeric;
  v_cluster_weight numeric;
  v_center_lat double precision;
  v_center_lng double precision;
  v_used uuid[] := '{}';
  v_cold boolean;
  v_cluster_id int := 0;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'operations_manager', 'store_manager', 'accountant'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT coalesce(jsonb_agg(row_to_json(o)::jsonb ORDER BY o.created_at DESC), '[]'::jsonb)
  INTO v_orders
  FROM (
    SELECT
      sd.id AS sales_document_id,
      sd.document_number,
      sd.total_amount AS value_usd,
      sd.created_at,
      c.id AS customer_id,
      c.name AS customer_name,
      c.latitude::double precision AS lat,
      c.longitude::double precision AS lng,
      (
        SELECT coalesce(sum(sdl.quantity), 0) * 0.5
        FROM public.sales_document_lines sdl
        WHERE sdl.document_id = sd.id
      ) AS weight_kg,
      public.sales_document_requires_cold_chain(sd.id) AS requires_cold_chain
    FROM public.sales_documents sd
    JOIN public.customers c ON c.id = sd.customer_id
    WHERE sd.document_type = 'packing_list'
      AND sd.status NOT IN ('cancelled', 'void')
      AND c.latitude IS NOT NULL
      AND c.longitude IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.manifest_stops ms
        JOIN public.dispatch_manifests m ON m.id = ms.manifest_id
        WHERE ms.sales_document_id = sd.id
          AND ms.status = 'pending'
          AND m.status NOT IN ('completed', 'cancelled')
      )
  ) o;

  FOR v_seed IN
    SELECT
      (elem->>'sales_document_id')::uuid AS sales_document_id,
      (elem->>'lat')::double precision AS lat,
      (elem->>'lng')::double precision AS lng
    FROM jsonb_array_elements(v_orders) elem
    ORDER BY (elem->>'created_at')::timestamptz DESC
  LOOP
    IF v_seed.sales_document_id = ANY (v_used) THEN
      CONTINUE;
    END IF;

    v_cluster_docs := ARRAY[]::uuid[];
    v_cluster_value := 0;
    v_cluster_weight := 0;
    v_center_lat := 0;
    v_center_lng := 0;
    v_cold := false;

    FOR v_member IN
      SELECT
        (elem->>'sales_document_id')::uuid AS sales_document_id,
        (elem->>'lat')::double precision AS lat,
        (elem->>'lng')::double precision AS lng,
        (elem->>'value_usd')::numeric AS value_usd,
        (elem->>'weight_kg')::numeric AS weight_kg,
        coalesce((elem->>'requires_cold_chain')::boolean, false) AS requires_cold_chain
      FROM jsonb_array_elements(v_orders) elem
      WHERE public._geo_distance_km(
        v_seed.lat, v_seed.lng,
        (elem->>'lat')::double precision,
        (elem->>'lng')::double precision
      ) <= 2.0
    LOOP
      IF v_member.sales_document_id = ANY (v_used) THEN
        CONTINUE;
      END IF;
      v_cluster_docs := array_append(v_cluster_docs, v_member.sales_document_id);
      v_cluster_value := v_cluster_value + coalesce(v_member.value_usd, 0);
      v_cluster_weight := v_cluster_weight + coalesce(v_member.weight_kg, 0);
      v_center_lat := v_center_lat + v_member.lat;
      v_center_lng := v_center_lng + v_member.lng;
      IF v_member.requires_cold_chain THEN
        v_cold := true;
      END IF;
    END LOOP;

    IF coalesce(array_length(v_cluster_docs, 1), 0) >= 5 THEN
      v_cluster_id := v_cluster_id + 1;
      v_used := v_used || v_cluster_docs;
      v_center_lat := v_center_lat / array_length(v_cluster_docs, 1);
      v_center_lng := v_center_lng / array_length(v_cluster_docs, 1);

      v_clusters := v_clusters || jsonb_build_object(
        'cluster_id', format('cluster-%s', v_cluster_id),
        'center_lat', v_center_lat,
        'center_lng', v_center_lng,
        'order_count', array_length(v_cluster_docs, 1),
        'total_value_usd', round(v_cluster_value, 2),
        'total_weight_kg', round(v_cluster_weight, 2),
        'requires_cold_chain', v_cold,
        'sales_document_ids', to_jsonb(v_cluster_docs)
      );
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'orders', v_orders,
    'clusters', v_clusters,
    'as_of', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_order_cluster_sweep() TO authenticated;

-- ── One-shot cluster manifest ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_cluster_manifest(
  p_sales_document_ids uuid[],
  p_vehicle_id uuid,
  p_driver_profile_id uuid,
  p_manifest_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_manifest jsonb;
  v_manifest_id uuid;
  v_doc_id uuid;
  v_seq int := 0;
  v_assigned int := 0;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'operations_manager', 'store_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  IF p_sales_document_ids IS NULL OR array_length(p_sales_document_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Select at least one packing list';
  END IF;

  SELECT public.create_dispatch_manifest(
    p_vehicle_id, p_driver_profile_id, p_manifest_number, NULL,
    'Cluster sweep auto-manifest'
  ) INTO v_manifest;

  v_manifest_id := (v_manifest->>'manifest_id')::uuid;

  FOREACH v_doc_id IN ARRAY p_sales_document_ids LOOP
    PERFORM public.assign_manifest_stop(v_manifest_id, v_doc_id, NULL);
    v_seq := v_seq + 1;
    v_assigned := v_assigned + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'manifest_id', v_manifest_id,
    'manifest_number', v_manifest->>'manifest_number',
    'stops_assigned', v_assigned
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_cluster_manifest(uuid[], uuid, uuid, text) TO authenticated;

-- ── Med-Points loyalty on B2B requisitions ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.submit_b2b_requisition(
  p_lines jsonb,
  p_notes text DEFAULT NULL,
  p_apply_loyalty_discount boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cid uuid;
  v_req_id uuid;
  v_req_num text;
  v_line jsonb;
  v_total numeric := 0;
  v_gate jsonb;
  v_order_ref text;
  v_points numeric;
  v_discount_pct numeric := 0;
  v_loyalty_points_cost constant numeric := 1000;
  v_loyalty_discount_pct constant numeric := 5;
BEGIN
  v_cid := public._portal_customer_id();
  IF v_cid IS NULL THEN RAISE EXCEPTION 'Customer portal access only'; END IF;
  IF p_lines IS NULL OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Add at least one line';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_total := v_total + coalesce((v_line->>'line_total')::numeric, 0);
  END LOOP;
  IF v_total <= 0 THEN RAISE EXCEPTION 'Requisition total must be positive'; END IF;

  IF p_apply_loyalty_discount THEN
    SELECT med_points_balance INTO v_points
    FROM public.customers
    WHERE id = v_cid
    FOR UPDATE;

    IF coalesce(v_points, 0) < v_loyalty_points_cost THEN
      RAISE EXCEPTION 'Need at least % Med-Points for loyalty discount', v_loyalty_points_cost::int;
    END IF;

    v_discount_pct := v_loyalty_discount_pct;
    UPDATE public.customers
    SET med_points_balance = med_points_balance - v_loyalty_points_cost,
        updated_at = now()
    WHERE id = v_cid;
  END IF;

  v_req_num := 'BR-' || to_char(now(), 'YYYYMMDD-HH24MISS');

  INSERT INTO public.b2b_requisitions (
    requisition_number, customer_id, submitted_by, status, lines, total_amount, notes
  ) VALUES (
    v_req_num, v_cid, auth.uid(), 'pending', p_lines, v_total, p_notes
  )
  RETURNING id INTO v_req_id;

  SELECT public.create_pos_gate_order(
    v_cid, p_lines, 'cash', 'USD', false, false, NULL, v_discount_pct
  ) INTO v_gate;

  v_order_ref := v_gate->>'order_ref';

  UPDATE public.pos_gate_orders
  SET order_source = 'b2b_portal'
  WHERE order_ref = v_order_ref;

  UPDATE public.b2b_requisitions
  SET
    status = 'queued_cashier',
    gate_order_id = (v_gate->>'gate_order_id')::uuid,
    total_amount = coalesce((v_gate->>'total_amount')::numeric, v_total),
    updated_at = now()
  WHERE id = v_req_id;

  RETURN jsonb_build_object(
    'requisition_id', v_req_id,
    'requisition_number', v_req_num,
    'order_ref', v_order_ref,
    'status', 'queued_cashier',
    'total_amount', v_gate->>'total_amount',
    'loyalty_discount_applied', p_apply_loyalty_discount,
    'med_points_redeemed', CASE WHEN p_apply_loyalty_discount THEN v_loyalty_points_cost ELSE 0 END
  );
END;
$$;

-- ── Portal access status (finance UI) ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_customer_portal_access(p_customer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile record;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT p.id, p.email, p.full_name, p.status
  INTO v_profile
  FROM public.profiles p
  WHERE p.customer_id = p_customer_id
    AND p.app_role = 'customer_portal'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('has_portal', false);
  END IF;

  RETURN jsonb_build_object(
    'has_portal', true,
    'profile_id', v_profile.id,
    'email', v_profile.email,
    'full_name', v_profile.full_name,
    'status', v_profile.status
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_customer_portal_access(uuid) TO authenticated;

-- Queue welcome SMS (credentials sent after edge function creates auth user)
CREATE OR REPLACE FUNCTION public.queue_portal_welcome_sms(
  p_customer_id uuid,
  p_phone_number text,
  p_message_body text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_base text;
BEGIN
  v_base := public.get_portal_base_url();
  INSERT INTO public.outbound_sms_queue (
    customer_id, phone_number, message_body, tracking_url, status
  ) VALUES (
    p_customer_id,
    p_phone_number,
    p_message_body,
    rtrim(v_base, '/') || '/portal/login',
    'pending'
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.queue_portal_welcome_sms(uuid, text, text) TO service_role;

-- Patch dispatch SMS to use canonical portal base URL
CREATE OR REPLACE FUNCTION public.mark_manifest_dispatched(p_manifest_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_manifest public.dispatch_manifests%ROWTYPE;
  v_base_url text;
  v_stop record;
  v_slug text;
  v_phone text;
  v_msg text;
  v_count int := 0;
BEGIN
  IF public.get_app_role() NOT IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager', 'store_manager') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO v_manifest FROM public.dispatch_manifests WHERE id = p_manifest_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Manifest not found'; END IF;
  IF v_manifest.status NOT IN ('draft', 'dispatched') THEN
    RAISE EXCEPTION 'Manifest cannot be dispatched from status %', v_manifest.status;
  END IF;

  UPDATE public.dispatch_manifests
  SET status = 'dispatched', dispatched_at = now(), updated_at = now()
  WHERE id = p_manifest_id;

  v_base_url := public.get_portal_base_url();

  FOR v_stop IN
    SELECT ms.id AS stop_id, sd.customer_id, c.name AS customer_name,
           c.contact_number, c.portal_tracking_slug
    FROM public.manifest_stops ms
    JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
    JOIN public.customers c ON c.id = sd.customer_id
    WHERE ms.manifest_id = p_manifest_id
  LOOP
    v_phone := nullif(trim(v_stop.contact_number), '');
    IF v_phone IS NULL THEN CONTINUE; END IF;

    v_slug := v_stop.portal_tracking_slug;
    IF v_slug IS NULL THEN
      v_slug := lower(substr(md5(v_stop.customer_id::text), 1, 12));
      UPDATE public.customers SET portal_tracking_slug = v_slug WHERE id = v_stop.customer_id;
    END IF;

    v_msg := format(
      'Your delivery from Wholesale Pharma is on the way (manifest %s). Track: %s/portal/track/%s',
      v_manifest.manifest_number,
      rtrim(v_base_url, '/'),
      v_slug
    );

    INSERT INTO public.outbound_sms_queue (
      manifest_id, customer_id, phone_number, message_body, tracking_url
    ) VALUES (
      p_manifest_id,
      v_stop.customer_id,
      v_phone,
      v_msg,
      rtrim(v_base_url, '/') || '/portal/track/' || v_slug
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'manifest_id', p_manifest_id,
    'status', 'dispatched',
    'sms_queued', v_count,
    'portal_base_url', v_base_url
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_b2b_requisition(jsonb, text, boolean) TO authenticated;
