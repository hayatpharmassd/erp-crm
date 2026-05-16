-- HR workspace: HR admins may SELECT all expense rows (claims + direct) for oversight and dashboards.
DROP POLICY IF EXISTS "read_roles_select" ON public.expenses;

CREATE POLICY "read_roles_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (
    submitted_by = auth.uid()
    OR public.get_app_role() IN (
      'accountant',
      'auditor',
      'ceo',
      'accounting_assistant',
      'admin',
      'hr_admin'
    )
  );
