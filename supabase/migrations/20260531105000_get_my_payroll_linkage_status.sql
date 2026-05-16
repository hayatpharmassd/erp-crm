-- Payroll login linkage diagnostics (SECURITY DEFINER).
-- Reps cannot SELECT unlinked employee rows under RLS; this RPC reports match-by-email vs linked state safely.

CREATE OR REPLACE FUNCTION public.get_my_payroll_linkage_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid    uuid := auth.uid();
  v_email  text;
  v_emp    public.employees%ROWTYPE;
  v_count  integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('state', 'not_authenticated');
  END IF;

  SELECT lower(btrim(email)) INTO v_email FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR v_email IS NULL OR v_email = '' THEN
    RETURN jsonb_build_object(
      'state', 'no_profile_email',
      'hint', 'Your account has no email on file. Ask an administrator to fix your profile so HR can match payroll.'
    );
  END IF;

  -- Linked row (same user)
  SELECT * INTO v_emp
    FROM public.employees e
    WHERE e.deleted_at IS NULL AND e.profile_id = v_uid
    ORDER BY e.created_at
    LIMIT 1;

  IF FOUND THEN
    IF v_emp.is_active THEN
      RETURN jsonb_build_object(
        'state', 'linked',
        'employee_id', v_emp.id,
        'full_name', v_emp.full_name,
        'is_active', true
      );
    END IF;
    RETURN jsonb_build_object(
      'state', 'linked_inactive',
      'employee_id', v_emp.id,
      'full_name', v_emp.full_name,
      'is_active', false,
      'hint', 'Your payroll row is deactivated. CRM territory and payslips are blocked until HR re-activates you.'
    );
  END IF;

  -- Match by email while profile_id not set (CRM cannot resolve employee until HR links)
  SELECT COUNT(*) INTO v_count
    FROM public.employees e
    WHERE e.deleted_at IS NULL
      AND e.profile_id IS NULL
      AND e.email IS NOT NULL
      AND btrim(e.email) <> ''
      AND lower(btrim(e.email)) = v_email;

  IF v_count = 1 THEN
    SELECT * INTO v_emp
      FROM public.employees e
      WHERE e.deleted_at IS NULL
        AND e.profile_id IS NULL
        AND e.email IS NOT NULL
        AND btrim(e.email) <> ''
        AND lower(btrim(e.email)) = v_email
      LIMIT 1;
    RETURN jsonb_build_object(
      'state', 'email_match_unlinked',
      'employee_id', v_emp.id,
      'full_name', v_emp.full_name,
      'is_active', v_emp.is_active,
      'hint',
        'HR must open Payroll → Staff, edit this employee, and set Profile to your login. Your app account email matches the payroll row but employees.profile_id is empty.'
    );
  END IF;

  IF v_count > 1 THEN
    RETURN jsonb_build_object(
      'state', 'ambiguous_email',
      'count', v_count,
      'hint', 'Multiple payroll rows share this email. HR must fix duplicate emails or link the correct row to your profile manually.'
    );
  END IF;

  RETURN jsonb_build_object(
    'state', 'no_employee_row',
    'hint',
      'No payroll employee row matches this login (by profile link or email). Ask HR to add you in Payroll with the same email as this account, then link Profile.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_payroll_linkage_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_payroll_linkage_status() TO authenticated;

COMMENT ON FUNCTION public.get_my_payroll_linkage_status() IS
  'Returns payroll↔login linkage state for the current user (for MR/SR dashboards and Profile diagnostics).';
