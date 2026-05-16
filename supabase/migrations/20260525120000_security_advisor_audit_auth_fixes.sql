-- Supabase Database Linter fixes:
--   0011 function_search_path_mutable (private.audit_module_for_table, private.audit_severity_for_event)
--   0028/0029 anon|authenticated SECURITY DEFINER on public.log_auth_event_failed
--     → private DEFINER implementation + public SECURITY INVOKER wrapper (same as resolve_login_email)

-- ── 1) Pin search_path on audit helpers ─────────────────────────────────────

CREATE OR REPLACE FUNCTION private.audit_module_for_table(p_table text)
  RETURNS public.audit_module
  LANGUAGE sql
  IMMUTABLE
  SET search_path = public
AS $$
  SELECT CASE
    WHEN p_table IN ('invoices', 'invoice_payments', 'invoice_payment_lines', 'customers', 'receivables') THEN 'CRM'::public.audit_module
    WHEN p_table IN ('accounts', 'transfers', 'cashbook_entries', 'journal_entries', 'journal_lines', 'payables', 'receivables', 'forex_rates') THEN 'FIN'::public.audit_module
    WHEN p_table IN ('employees', 'payroll_runs', 'payroll_run_items', 'petty_cash_floats') THEN 'HR'::public.audit_module
    WHEN p_table IN ('daily_collections', 'due_collections', 'custody_submissions', 'custody_balances', 'ssp_exchanges') THEN 'OPS'::public.audit_module
    WHEN p_table IN ('profiles', 'notifications', 'system_settings') THEN 'SYS'::public.audit_module
    ELSE 'ERP'::public.audit_module
  END;
$$;

CREATE OR REPLACE FUNCTION private.audit_severity_for_event(
  p_action public.audit_action,
  p_record_count integer,
  p_table text
)
  RETURNS public.audit_severity
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = public
AS $$
DECLARE
  v_bulk_threshold integer := 100;
BEGIN
  IF p_action IN ('EXPORT', 'DELETE') THEN
    RETURN 'HIGH'::public.audit_severity;
  END IF;
  IF p_action = 'READ' AND coalesce(p_record_count, 0) >= v_bulk_threshold THEN
    RETURN 'HIGH'::public.audit_severity;
  END IF;
  IF p_action IN ('LOGIN', 'LOGOUT') THEN
    RETURN 'MEDIUM'::public.audit_severity;
  END IF;
  IF p_table IN ('accounts', 'transfers', 'payables', 'payroll_runs', 'invoice_payments') AND p_action = 'UPDATE' THEN
    RETURN 'MEDIUM'::public.audit_severity;
  END IF;
  RETURN 'LOW'::public.audit_severity;
END;
$$;

-- ── 2) Failed login audit: private DEFINER + public INVOKER ─────────────────

CREATE OR REPLACE FUNCTION private.log_auth_event_failed(p_identifier text)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_hash text;
  v_meta jsonb;
  v_trimmed text := left(btrim(coalesce(p_identifier, '')), 320);
BEGIN
  IF length(v_trimmed) = 0 THEN
    RETURN NULL;
  END IF;

  v_hash := encode(digest(lower(v_trimmed), 'sha256'), 'hex');
  v_meta := jsonb_build_object(
    'event', 'login_failed',
    'identifier_hash', v_hash,
    'attempted_at', now()
  );

  SELECT private.insert_audit_event(
    'auth',
    gen_random_uuid(),
    'LOGIN'::public.audit_action,
    NULL,
    v_meta,
    NULL,
    NULL,
    NULL, NULL,
    NULL, NULL, NULL,
    NULL,
    'SYS'::public.audit_module,
    'HIGH'::public.audit_severity,
    NULL,
    'Failed login attempt'
  ) INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION private.log_auth_event_failed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.log_auth_event_failed(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.log_auth_event_failed(p_identifier text)
  RETURNS uuid
  LANGUAGE sql
  SECURITY INVOKER
  SET search_path = public
AS $$
  SELECT private.log_auth_event_failed($1);
$$;

REVOKE ALL ON FUNCTION public.log_auth_event_failed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_auth_event_failed(text) TO anon, authenticated;
