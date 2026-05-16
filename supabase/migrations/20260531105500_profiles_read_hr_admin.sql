-- HR admins need to read active profiles when linking payroll rows (employees.profile_id).
DROP POLICY IF EXISTS "read_roles_select" ON public.profiles;
CREATE POLICY "read_roles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant',
    'auditor',
    'ceo',
    'hr_admin',
    'accounting_assistant',
    'wholesale_manager',
    'operations_manager'
  ));
