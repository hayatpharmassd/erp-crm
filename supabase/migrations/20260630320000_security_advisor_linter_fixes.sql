-- Supabase Database Linter remediation (0011, 0024, 0028, partial 0029)
-- See: 20260517100000, 20260518100000, 20260525120000_security_advisor_audit_auth_fixes.sql

-- ═══════════════════════════════════════════════════════════════════════════
-- 1) function_search_path_mutable (0011)
-- ═══════════════════════════════════════════════════════════════════════════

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
SET search_path = public
AS $$
  SELECT 6371.0 * 2 * asin(sqrt(greatest(0::double precision,
    power(sin(radians(p_lat2 - p_lat1) / 2), 2) +
    cos(radians(p_lat1)) * cos(radians(p_lat2)) *
    power(sin(radians(p_lon2 - p_lon1) / 2), 2)
  )));
$$;

CREATE OR REPLACE FUNCTION public.haversine_meters(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public
AS $$
  SELECT round(
    (6371000.0 * acos(
      least(1::double precision,
        greatest(-1::double precision,
          cos(radians(lat1)) * cos(radians(lat2))
          * cos(radians(lon2) - radians(lon1))
          + sin(radians(lat1)) * sin(radians(lat2))
        )
      )
    ))::numeric,
    2
  );
$$;

CREATE OR REPLACE FUNCTION public._rep_rank_from_xp(p_xp int)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_xp >= 1500 THEN jsonb_build_object(
      'rank_name', 'Platinum Distributor', 'rank_level', 4,
      'xp_floor', 1500, 'xp_ceiling', NULL, 'xp_to_next', 0, 'progress_pct', 100
    )
    WHEN p_xp >= 600 THEN jsonb_build_object(
      'rank_name', 'Gold Distributor', 'rank_level', 3,
      'xp_floor', 600, 'xp_ceiling', 1499,
      'xp_to_next', 1500 - p_xp,
      'progress_pct', round(((p_xp - 600)::numeric / 900) * 100, 1)
    )
    WHEN p_xp >= 200 THEN jsonb_build_object(
      'rank_name', 'Silver Distributor', 'rank_level', 2,
      'xp_floor', 200, 'xp_ceiling', 599,
      'xp_to_next', 600 - p_xp,
      'progress_pct', round(((p_xp - 200)::numeric / 400) * 100, 1)
    )
    ELSE jsonb_build_object(
      'rank_name', 'Bronze Distributor', 'rank_level', 1,
      'xp_floor', 0, 'xp_ceiling', 199,
      'xp_to_next', 200 - p_xp,
      'progress_pct', round((p_xp::numeric / 200) * 100, 1)
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.touch_crm_daily_field_plan()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_customers_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_crm_ugc_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_crm_field_visit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_crm_health_facility()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_crm_pharmacy_smart_visit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_leave_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_advance_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_document_vault_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_leave_request_lock_final_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status IN ('approved', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Leave request is already %; status cannot be changed', OLD.status;
  END IF;
  RETURN NEW;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2) rls_policy_always_true (0024) — replace USING/WITH CHECK (true) on writes
-- ═══════════════════════════════════════════════════════════════════════════

-- Shared role helpers (inline) for ops / finance / warehouse tables
-- admin always included; auditor read-only where noted

DROP POLICY IF EXISTS authenticated_all ON public.custody_deposit_clearances;
CREATE POLICY custody_deposit_clearances_rw ON public.custody_deposit_clearances
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.discount_rules;
CREATE POLICY discount_rules_select ON public.discount_rules
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'operations_manager', 'auditor'
  ));
CREATE POLICY discount_rules_maintain ON public.discount_rules
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin', 'wholesale_manager', 'accounting_assistant'))
  WITH CHECK (public.get_app_role() IN ('admin', 'wholesale_manager', 'accounting_assistant'));

DROP POLICY IF EXISTS dispatch_manifests_auth ON public.dispatch_manifests;
CREATE POLICY dispatch_manifests_rw ON public.dispatch_manifests
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'operations_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'wholesale_manager', 'operations_manager', 'accounting_assistant', 'store_manager'
  ));

DROP POLICY IF EXISTS manifest_stops_auth ON public.manifest_stops;
CREATE POLICY manifest_stops_rw ON public.manifest_stops
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'operations_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'wholesale_manager', 'operations_manager', 'accounting_assistant', 'store_manager'
  ));

DROP POLICY IF EXISTS forex_variance_finance_insert ON public.forex_variance_ledger;
CREATE POLICY forex_variance_finance_insert ON public.forex_variance_ledger
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.inventory_adjustments;
CREATE POLICY inventory_adjustments_rw ON public.inventory_adjustments
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.physical_stock_takes;
DROP POLICY IF EXISTS authenticated_all ON public.physical_stock_take_lines;
CREATE POLICY physical_stock_takes_rw ON public.physical_stock_takes
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager'
  ));
CREATE POLICY physical_stock_take_lines_rw ON public.physical_stock_take_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager'
  ));

DROP POLICY IF EXISTS purchase_order_lines_finance ON public.purchase_order_lines;
CREATE POLICY purchase_order_lines_finance ON public.purchase_order_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accountant', 'accounting_assistant', 'wholesale_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.rep_daily_collection_targets;
CREATE POLICY rep_daily_collection_targets_rw ON public.rep_daily_collection_targets
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accountant', 'accounting_assistant', 'wholesale_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.sales_documents;
DROP POLICY IF EXISTS authenticated_all ON public.sales_document_lines;
CREATE POLICY sales_documents_rw ON public.sales_documents
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'operations_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager', 'operations_manager'
  ));
CREATE POLICY sales_document_lines_rw ON public.sales_document_lines
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'operations_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager', 'operations_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.sku_reorder_levels;
DROP POLICY IF EXISTS authenticated_all ON public.warehouse_bins;
CREATE POLICY sku_reorder_levels_rw ON public.sku_reorder_levels
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager'
  ));
CREATE POLICY warehouse_bins_rw ON public.warehouse_bins
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager',
    'store_manager', 'auditor'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'accounting_assistant', 'wholesale_manager', 'store_manager'
  ));

DROP POLICY IF EXISTS authenticated_all ON public.stock_batches;

DROP POLICY IF EXISTS ssp_drawer_ledger_insert ON public.ssp_drawer_ledger;
CREATE POLICY ssp_drawer_ledger_insert ON public.ssp_drawer_ledger
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'accountant', 'accounting_assistant', 'wholesale_manager', 'store_manager'
  ));

-- ═══════════════════════════════════════════════════════════════════════════
-- 3) anon_security_definer_function_executable (0028)
--    Re-apply PUBLIC/anon revoke; grant authenticated on client RPCs only.
-- ═══════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT
      format(
        'public.%I(%s)',
        p.proname,
        pg_catalog.pg_get_function_identity_arguments(p.oid)
      ) AS func_sig,
      p.oid AS func_oid,
      p.proname AS pname
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
  LOOP
    -- Trigger-only: no PostgREST RPC surface (clears spurious 0029 on trg_* / touch_*)
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgfoid = r.func_oid) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.func_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.func_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.func_sig);
      CONTINUE;
    END IF;

    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.func_sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.func_sig);

    IF r.pname IN ('fn_audit_trigger', 'post_to_account') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.func_sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.func_sig);
    END IF;
  END LOOP;
END $$;

-- Intentional anon RPCs (login; portal uses invoker wrappers in 20260630330000)
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_auth_event_failed(text) TO anon, authenticated;

-- Immutable helpers: no anon
REVOKE ALL ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) TO authenticated;

REVOKE ALL ON FUNCTION public.parse_gs1_datamatrix(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.parse_gs1_datamatrix(text) TO authenticated;
