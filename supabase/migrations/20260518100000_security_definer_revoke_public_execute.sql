-- Supabase Database Linter
--   0028_anon_security_definer_function_executable
--
-- Unauthenticated users inherit EXECUTE on new functions via the implicit
-- PUBLIC role. REVOKE FROM `anon` alone is not enough; revoke PUBLIC first,
-- then grant EXECUTE only to `authenticated` for intentional client RPCs.
--
-- Internal helpers (e.g. post_to_account) stay non-callable from PostgREST;
-- trigger/definer bodies still run as the function owner.
--
-- Lint 0029: addressed for client RPCs in 20260519120000_rpc_security_invoker_wrappers.sql
-- (definer bodies in `private`, public wrappers are SECURITY INVOKER).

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
      p.proname AS pname
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.func_sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.func_sig);

    IF r.pname IN ('fn_audit_trigger', 'post_to_account') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.func_sig);
    ELSE
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.func_sig);
    END IF;
  END LOOP;
END $$;
