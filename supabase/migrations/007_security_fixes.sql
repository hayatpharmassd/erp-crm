-- Security fixes: mutable search_path on SECURITY INVOKER functions,
-- and PUBLIC execute access on SECURITY DEFINER functions.

-- ── Category 1: Add SET search_path = public to SECURITY INVOKER functions ──

CREATE OR REPLACE FUNCTION public.get_app_role()
  RETURNS public.app_role
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
  SET search_path = public
AS $$
  SELECT (auth.jwt() -> 'app_metadata' ->> 'app_role')::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
  SET search_path = public
AS $$
  SELECT public.get_app_role() = 'admin'::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ── Category 2 & 3: Restrict SECURITY DEFINER functions to authenticated role ──

REVOKE EXECUTE ON FUNCTION public.get_next_ledger_balance(text, date, numeric, numeric) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.get_next_ledger_balance(text, date, numeric, numeric) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.run_payroll(text, uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.run_payroll(text, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric) TO authenticated;
