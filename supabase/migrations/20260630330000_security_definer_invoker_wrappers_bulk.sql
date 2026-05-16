-- Supabase linter 0028 / 0029: public PostgREST RPCs must be SECURITY INVOKER.
-- Definer bodies live in `private` (not exposed in config.toml schemas).
-- Pattern: 20260519120000_rpc_security_invoker_wrappers.sql

GRANT USAGE ON SCHEMA private TO anon, authenticated;

-- ── Portal RPCs (anon + authenticated via public invoker wrappers) ───────────

CREATE OR REPLACE FUNCTION private.get_portal_base_url()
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

CREATE OR REPLACE FUNCTION private.get_portal_delivery_tracking(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id uuid;
BEGIN
  SELECT id INTO v_customer_id
  FROM public.customers
  WHERE portal_tracking_slug = nullif(trim(p_slug), '');

  IF v_customer_id IS NULL THEN
    RETURN jsonb_build_object('found', false);
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'customer_name', (SELECT name FROM public.customers WHERE id = v_customer_id),
    'active_deliveries', (
      SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.dispatched_at DESC NULLS LAST), '[]'::jsonb)
      FROM (
        SELECT dm.manifest_number,
               dm.status,
               dm.dispatched_at,
               fv.label AS vehicle_label,
               ms.sequence_no,
               ms.status AS stop_status,
               sd.document_number
        FROM public.manifest_stops ms
        JOIN public.dispatch_manifests dm ON dm.id = ms.manifest_id
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        LEFT JOIN public.fleet_vehicles fv ON fv.id = dm.vehicle_id
        WHERE sd.customer_id = v_customer_id
          AND dm.status IN ('dispatched', 'in_transit')
          AND ms.status <> 'delivered'
        ORDER BY dm.dispatched_at DESC NULLS LAST, ms.sequence_no
        LIMIT 20
      ) x
    ),
    'recent_deliveries', (
      SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.delivered_at DESC NULLS LAST), '[]'::jsonb)
      FROM (
        SELECT dm.manifest_number,
               ms.delivered_at,
               sd.document_number
        FROM public.manifest_stops ms
        JOIN public.dispatch_manifests dm ON dm.id = ms.manifest_id
        JOIN public.sales_documents sd ON sd.id = ms.sales_document_id
        WHERE sd.customer_id = v_customer_id
          AND ms.status = 'delivered'
        ORDER BY ms.delivered_at DESC NULLS LAST
        LIMIT 5
      ) x
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION private.get_portal_base_url() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.get_portal_delivery_tracking(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.get_portal_base_url() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION private.get_portal_delivery_tracking(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_portal_base_url()
RETURNS text
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT private.get_portal_base_url();
$$;

CREATE OR REPLACE FUNCTION public.get_portal_delivery_tracking(p_slug text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT private.get_portal_delivery_tracking($1);
$$;

REVOKE ALL ON FUNCTION public.get_portal_base_url() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_portal_delivery_tracking(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_portal_base_url() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_portal_delivery_tracking(text) TO anon, authenticated;

-- Bulk wrap: see 20260630350000_security_definer_invoker_wrappers_apply.sql

-- Trigger-only definer helpers: not PostgREST RPCs
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT format(
      'public.%I(%s)',
      p.proname,
      pg_catalog.pg_get_function_identity_arguments(p.oid)
    ) AS func_sig,
    p.oid AS func_oid
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
  LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgfoid = r.func_oid) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.func_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.func_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.func_sig);
    END IF;
  END LOOP;
END $$;
