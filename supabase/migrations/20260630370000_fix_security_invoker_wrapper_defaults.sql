-- Fix wrap for functions with DEFAULT args (avoid format() on pg_get_function_arguments).

GRANT USAGE ON SCHEMA private TO anon, authenticated;

DO $$
DECLARE
  r record;
  v_def text;
  v_call text;
  v_stmt text;
  v_vol text;
  v_priv_sig text;
  v_pub_sig text;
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
      CASE p.provolatile
        WHEN 'i' THEN 'IMMUTABLE '
        WHEN 's' THEN 'STABLE '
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
      v_priv_sig := 'private.' || quote_ident(r.proname) || '(' || r.idargs || ')';
      v_pub_sig := 'public.' || quote_ident(r.proname) || '(' || r.idargs || ')';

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
        v_stmt := 'PERFORM private.' || quote_ident(r.proname) || '(' || v_call || ')';
      ELSIF r.proretset THEN
        v_stmt := 'RETURN QUERY SELECT * FROM private.' || quote_ident(r.proname) || '(' || v_call || ')';
      ELSE
        v_stmt := 'RETURN private.' || quote_ident(r.proname) || '(' || v_call || ')';
      END IF;

      v_vol := r.volatility_kw;

      EXECUTE
        'CREATE OR REPLACE FUNCTION public.' || quote_ident(r.proname) || '(' || r.args_with_defaults || ')' ||
        ' RETURNS ' || r.result_type ||
        ' LANGUAGE plpgsql ' || v_vol || 'SECURITY INVOKER' ||
        ' SET search_path = public AS $w$ BEGIN ' || v_stmt || '; END; $w$';

      EXECUTE 'REVOKE ALL ON FUNCTION ' || v_priv_sig || ' FROM PUBLIC';
      EXECUTE 'REVOKE ALL ON FUNCTION public.' || quote_ident(r.proname) || '(' || r.idargs || ') FROM PUBLIC';

      IF r.proname = ANY (v_anon_rpc) THEN
        EXECUTE 'GRANT EXECUTE ON FUNCTION ' || v_priv_sig || ' TO anon, authenticated';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || quote_ident(r.proname) || '(' || r.idargs || ') TO anon, authenticated';
      ELSE
        EXECUTE 'GRANT EXECUTE ON FUNCTION ' || v_priv_sig || ' TO authenticated';
        EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || quote_ident(r.proname) || '(' || r.idargs || ') TO authenticated';
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING 'security invoker wrap skipped for public.%(%): %', r.proname, r.idargs, SQLERRM;
    END;
  END LOOP;
END $$;
