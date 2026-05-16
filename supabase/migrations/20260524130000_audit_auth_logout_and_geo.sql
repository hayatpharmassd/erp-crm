-- LOGOUT action + unauthenticated failed-login audit (brute-force trail)

ALTER TYPE public.audit_action ADD VALUE IF NOT EXISTS 'LOGOUT';

-- Failed sign-in attempts (no session yet)
CREATE OR REPLACE FUNCTION public.log_auth_event_failed(p_identifier text)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_hash text;
  v_meta jsonb;
BEGIN
  v_hash := encode(digest(lower(trim(coalesce(p_identifier, ''))), 'sha256'), 'hex');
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

REVOKE ALL ON FUNCTION public.log_auth_event_failed(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_auth_event_failed(text) TO anon;
GRANT EXECUTE ON FUNCTION public.log_auth_event_failed(text) TO authenticated;
