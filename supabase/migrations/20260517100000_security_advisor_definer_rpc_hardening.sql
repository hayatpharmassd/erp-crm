-- Supabase Database Linter:
--   0028_anon_security_definer_function_executable
--   0029_authenticated_security_definer_function_executable (partial)
--
-- 1) resolve_login_email: keep anon/authenticated access for login, but the
--    SECURITY DEFINER body lives in `private` (not exposed in PostgREST API
--    per supabase/config.toml schemas). Public entrypoint is SECURITY INVOKER.
-- 2) Revoke anon EXECUTE on every remaining SECURITY DEFINER function in public
--    (PostgREST should not allow unauthenticated calls to elevated RPCs).
-- 3) fn_audit_trigger: not an RPC; revoke anon + authenticated EXECUTE so it
--    cannot be invoked via /rest/v1/rpc/ (triggers still run as table owner).

-- ── A) Login email resolution: private implementation + public invoker ───────

CREATE OR REPLACE FUNCTION private.resolve_login_email(p_identifier text)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  t text := btrim(COALESCE(p_identifier, ''));
  found_email text;
BEGIN
  IF length(t) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT p.email INTO found_email
  FROM public.profiles p
  WHERE p.status = 'active'
    AND (
      lower(p.email) = lower(t)
      OR (p.username IS NOT NULL AND lower(p.username) = lower(t))
    )
  ORDER BY p.created_at DESC
  LIMIT 1;

  RETURN found_email;
END;
$$;

-- Invoker wrapper runs as anon/authenticated; they must resolve names in `private`.
GRANT USAGE ON SCHEMA private TO anon, authenticated;

REVOKE ALL ON FUNCTION private.resolve_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.resolve_login_email(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier text)
  RETURNS text
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
  SET search_path = public
AS $$
  SELECT private.resolve_login_email($1);
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO anon, authenticated;

-- ── B) Audit trigger: callable only from triggers, not PostgREST RPC ─────────

REVOKE ALL ON FUNCTION public.fn_audit_trigger() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_audit_trigger() FROM anon;
REVOKE ALL ON FUNCTION public.fn_audit_trigger() FROM authenticated;

-- ── C) Strip anon from all public SECURITY DEFINER functions ───────────────

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT format(
             'public.%I(%s)',
             p.proname,
             pg_catalog.pg_get_function_identity_arguments(p.oid)
           ) AS func_sig
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.func_sig);
  END LOOP;
END $$;
