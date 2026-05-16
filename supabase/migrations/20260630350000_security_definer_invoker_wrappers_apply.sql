-- Supabase linter 0029: wrap every public client RPC (SECURITY DEFINER → private + public INVOKER).
-- Completes 20260630330000 (portal + trigger revoke only). Idempotent on re-run.

GRANT USAGE ON SCHEMA private TO anon, authenticated;

DO $$
DECLARE
  r record;
  v_def text;
  v_call text;
  v_body text;
  v_vol text;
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
      pg_catalog.pg_get_function_result(p.oid) AS result_type,
      pg_catalog.pg_get_function_identity_arguments(p.oid) AS idargs,
      format('public.%I(%s)', p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)) AS pub_sig,
      format('private.%I(%s)', p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)) AS priv_sig,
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

      IF r.proretset THEN
        v_body := format('SELECT * FROM %s(%s)', r.priv_sig, v_call);
      ELSE
        v_body := format('SELECT %s(%s)', r.priv_sig, v_call);
      END IF;

      v_vol := r.volatility_kw;

      EXECUTE format(
        $fmt$
        CREATE OR REPLACE FUNCTION %s
        RETURNS %s
        LANGUAGE sql
        %sSECURITY INVOKER
        SET search_path = public
        AS $w$%s$w$
        $fmt$,
        r.pub_sig,
        r.result_type,
        v_vol,
        v_body
      );

      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.priv_sig);
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.pub_sig);

      IF r.proname = ANY (v_anon_rpc) THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.priv_sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.pub_sig);
      ELSE
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.priv_sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.pub_sig);
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING 'security invoker wrap skipped for %: %', r.pub_sig, SQLERRM;
    END;
  END LOOP;
END $$;

-- Ensure trigger-only definer functions stay off the PostgREST RPC surface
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
