-- Field commercial roles + CRM access + employees self-read via profile link.

-- HIFE CRM: allow SR / MR to use same customer row access as existing field CRM roles.
CREATE OR REPLACE FUNCTION private.can_access_hife_crm()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public
AS $$
  SELECT public.get_app_role() IN (
    'admin', 'ceo', 'hr_admin', 'accountant', 'accounting_assistant',
    'wholesale_manager', 'operations_manager', 'cashier',
    'sales_representative', 'marketing_representative'
  );
$$;

REVOKE ALL ON FUNCTION private.can_access_hife_crm() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_access_hife_crm() TO authenticated;

-- Payroll: any logged-in user may read their own employee row (territory / CRM linkage).
DROP POLICY IF EXISTS "employees_select_own_linked_profile" ON public.employees;
CREATE POLICY "employees_select_own_linked_profile" ON public.employees
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND profile_id IS NOT NULL
    AND profile_id = auth.uid()
  );
