-- Soft-deleted collection rows were still visible because write_roles_select /
-- read_roles_select (and pos_cashier_select) did not require deleted_at IS NULL.
-- RLS SELECT policies are OR'd, so any permissive policy without that filter
-- exposed deleted rows and broke list totals after delete.

-- daily_collections SELECT: hide soft-deleted rows for all roles
DROP POLICY IF EXISTS "write_roles_select" ON public.daily_collections;
CREATE POLICY "write_roles_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'accounting_assistant',
      'wholesale_manager', 'operations_manager'
    )
  );

DROP POLICY IF EXISTS "daily_collections_select" ON public.daily_collections;
CREATE POLICY "daily_collections_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'admin', 'operations_manager',
      'accounting_assistant', 'wholesale_manager'
    )
  );

DROP POLICY IF EXISTS "pos_cashier_select" ON public.daily_collections;
CREATE POLICY "pos_cashier_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('pos_attendant', 'cashier')
  );

-- due_collections SELECT: same fix
DROP POLICY IF EXISTS "read_roles_select" ON public.due_collections;
CREATE POLICY "read_roles_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'accounting_assistant',
      'wholesale_manager', 'operations_manager'
    )
  );

DROP POLICY IF EXISTS "due_collections_select" ON public.due_collections;
CREATE POLICY "due_collections_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN (
      'accountant', 'auditor', 'ceo', 'admin', 'operations_manager',
      'accounting_assistant', 'wholesale_manager'
    )
  );

DROP POLICY IF EXISTS "pos_cashier_select" ON public.due_collections;
CREATE POLICY "pos_cashier_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('pos_attendant', 'cashier')
  );

-- Soft-delete UPDATE: accountant/admin any row; AA/WM own rows only
DROP POLICY IF EXISTS "daily_collections_soft_delete" ON public.daily_collections;
CREATE POLICY "daily_collections_soft_delete" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      public.get_app_role() IN ('accountant', 'admin')
      OR (
        public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
        AND submitted_by = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.get_app_role() IN (
      'accountant', 'admin', 'accounting_assistant', 'wholesale_manager'
    )
  );

DROP POLICY IF EXISTS "due_collections_soft_delete" ON public.due_collections;
CREATE POLICY "due_collections_soft_delete" ON public.due_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      public.get_app_role() IN ('accountant', 'admin')
      OR (
        public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
        AND collected_by = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.get_app_role() IN (
      'accountant', 'admin', 'accounting_assistant', 'wholesale_manager'
    )
  );
