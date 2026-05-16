-- All active users may submit expense claims.
-- Employees may read their own payslips (profile link or matching email).
-- Track payslip email delivery per payroll line.

-- ----------------------------------------------------------------
-- 1. Expense claims — any active employee
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "staff_expense_claim_insert" ON public.expenses;
CREATE POLICY "employee_expense_claim_insert" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (
    entry_kind = 'claim'
    AND status = 'pending_approval'
    AND submitted_by = auth.uid()
    AND account_id IS NULL
    AND debit_account_id IS NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.status = 'active'
    )
  );

-- ----------------------------------------------------------------
-- 2. employees.profile_id — link payroll staff to login accounts
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS employees_profile_id_unique
  ON public.employees (profile_id)
  WHERE profile_id IS NOT NULL AND deleted_at IS NULL;

COMMENT ON COLUMN public.employees.profile_id IS
  'Optional link to profiles.id so the user can view payslips in the app.';

-- ----------------------------------------------------------------
-- 3. Payslip email tracking
-- ----------------------------------------------------------------
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS payslip_email_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS payslip_email_error text;

-- ----------------------------------------------------------------
-- 4. RLS — employees read own payroll data
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.employee_matches_current_user(p_employee_id uuid)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.employees e
      INNER JOIN public.profiles p ON p.id = auth.uid()
     WHERE e.id = p_employee_id
       AND e.deleted_at IS NULL
       AND (
         e.profile_id = auth.uid()
         OR (
           e.profile_id IS NULL
           AND e.email IS NOT NULL
           AND btrim(e.email) <> ''
           AND lower(btrim(e.email)) = lower(btrim(p.email))
         )
       )
  );
$$;

REVOKE ALL ON FUNCTION private.employee_matches_current_user(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.employee_matches_current_user(uuid) TO authenticated;

CREATE POLICY "employee_own_payroll_run_items" ON public.payroll_run_items
  FOR SELECT TO authenticated
  USING (private.employee_matches_current_user(employee_id));

DROP POLICY IF EXISTS "read_roles_select" ON public.payroll_runs;
CREATE POLICY "read_roles_select" ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (
    public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'accounting_assistant', 'admin'
    )
    OR EXISTS (
      SELECT 1
        FROM public.payroll_run_items pri
       WHERE pri.payroll_run_id = payroll_runs.id
         AND private.employee_matches_current_user(pri.employee_id)
    )
  );

-- Payslip emails are sent via supabase/functions/send-payroll-payslips (Resend).
