-- =============================================================
-- Migration: 009_security_hardening.sql
-- Purpose:   Harden all SECURITY DEFINER functions:
--              • Remove PUBLIC + anon execute on all of them
--              • Grant execute only to authenticated
--            Re-create SECURITY INVOKER functions with
--              SET search_path = public to fix mutable search path.
-- =============================================================

-- ── 1. Re-create SECURITY INVOKER functions with fixed search_path ─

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

-- ── 2. Remove PUBLIC + anon execute from SECURITY INVOKER functions ─
--    These are called by RLS policies so anon/unauthenticated users
--    must not be able to invoke them directly.

REVOKE EXECUTE ON FUNCTION public.get_app_role()  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_app_role()  FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_admin()      FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_admin()      FROM anon;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_updated_at() FROM anon;

-- ── 3. Remove PUBLIC + anon execute from SECURITY DEFINER functions ─

REVOKE EXECUTE ON FUNCTION public.confirm_custody(uuid, uuid, numeric, numeric, text)              FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.confirm_custody(uuid, uuid, numeric, numeric, text)              FROM anon;

REVOKE EXECUTE ON FUNCTION public.get_next_ledger_balance(text, date, numeric, numeric)            FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_next_ledger_balance(text, date, numeric, numeric)            FROM anon;

REVOKE EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric)     FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric)     FROM anon;

REVOKE EXECUTE ON FUNCTION public.run_payroll(text, uuid)                                          FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.run_payroll(text, uuid)                                          FROM anon;

REVOKE EXECUTE ON FUNCTION public.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) FROM anon;

REVOKE EXECUTE ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric)               FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric)               FROM anon;

-- ── 4. Grant execute only to authenticated ────────────────────────

GRANT EXECUTE ON FUNCTION public.confirm_custody(uuid, uuid, numeric, numeric, text)              TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_next_ledger_balance(text, date, numeric, numeric)            TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric)     TO authenticated;
GRANT EXECUTE ON FUNCTION public.run_payroll(text, uuid)                                          TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric)               TO authenticated;
