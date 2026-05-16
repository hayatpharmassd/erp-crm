-- Fix 20260630350000: use private.name($1,…) calls and preserve arg defaults in public wrappers.

GRANT USAGE ON SCHEMA private TO anon, authenticated;

DO $$
DECLARE
  r record;
  v_def text;
  v_call text;
  v_stmt text;
  v_vol text;
  v_pub_create text;
  v_anon_rpc text[] := ARRAY[
    'resolve_login_email',
    'log_auth_event_failed',
    'get_portal_base_url',
    'get_portal_delivery_tracking'
  ];
BEGIN
  FOR r IN
    SELECT
      p.oid,
      p.proname,
      p.pronargs,
      p.proretset,
      p.prorettype,
      pg_catalog.pg_get_function_result(p.oid) AS result_type,
      pg_catalog.pg_get_function_identity_arguments(p.oid) AS idargs,
      pg_catalog.pg_get_function_arguments(p.oid) AS args_with_defaults,
      format('public.%I(%s)', p.proname, pg_catalog.pg_get_function_arguments(p.oid)) AS pub_create_sig,
      format('private.%I(%s)', p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)) AS priv_sig,
      CASE p.provolatile
        WHEN 'i' THEN 'IMMUTABLE'
        WHEN 's' THEN 'STABLE'
        ELSE ''
      END AS volatility_kw
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgfoid = p.oid)
      AND p.proname NOT IN ('fn_audit_trigger', 'post_to_account')
  LOOP
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_proc p2
        JOIN pg_catalog.pg_namespace n2 ON n2.oid = p2.pronamespace
        WHERE n2.nspname = 'private'
          AND p2.proname = r.proname
          AND pg_catalog.pg_get_function_identity_arguments(p2.oid) = r.idargs
      ) THEN
        v_def := pg_catalog.pg_get_functiondef(r.oid);
        v_def := replace(v_def, 'CREATE OR REPLACE FUNCTION public.', 'CREATE OR REPLACE FUNCTION private.');
        v_def := replace(v_def, 'CREATE FUNCTION public.', 'CREATE FUNCTION private.');
        EXECUTE v_def;
      END IF;

      IF r.pronargs > 0 THEN
        SELECT string_agg(format('$%s', i), ', ' ORDER BY i)
        INTO v_call
        FROM generate_series(1, r.pronargs) AS i;
      ELSE
        v_call := '';
      END IF;

      IF r.prorettype = 'void'::regtype THEN
        v_stmt := format('PERFORM private.%I(%s)', r.proname, v_call);
      ELSIF r.proretset THEN
        v_stmt := format('RETURN QUERY SELECT * FROM private.%I(%s)', r.proname, v_call);
      ELSE
        v_stmt := format('RETURN private.%I(%s)', r.proname, v_call);
      END IF;

      v_vol := r.volatility_kw;
      IF v_vol <> '' THEN
        v_vol := v_vol || ' ';
      END IF;

      EXECUTE format(
        $fmt$
        CREATE OR REPLACE FUNCTION %s
        RETURNS %s
        LANGUAGE plpgsql
        %sSECURITY INVOKER
        SET search_path = public
        AS $w$
        BEGIN
          %s;
        END;
        $w$
        $fmt$,
        r.pub_create_sig,
        r.result_type,
        v_vol,
        v_stmt
      );

      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.priv_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.pub_create_sig);

      IF r.proname = ANY (v_anon_rpc) THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.priv_sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.pub_create_sig);
      ELSE
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.priv_sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.pub_create_sig);
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING 'security invoker wrap skipped for %: %', r.pub_create_sig, SQLERRM;
    END;
  END LOOP;
END $$;
