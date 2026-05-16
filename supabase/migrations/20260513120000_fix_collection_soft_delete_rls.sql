-- Fix daily/due collections soft-delete policies.
-- Migration 020 created these with auth.jwt() ->> 'app_role' (root-level claim)
-- but Supabase puts app_role inside app_metadata, not at root.
-- Result: the policy always evaluates NULL → accountants can never soft-delete.

-- daily_collections
DROP POLICY IF EXISTS "daily_collections_soft_delete" ON public.daily_collections;
CREATE POLICY "accountant_update" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accountant')
  WITH CHECK (public.get_app_role() = 'accountant');

-- Also fix the SELECT policy from the same bad migration
DROP POLICY IF EXISTS "daily_collections_select" ON public.daily_collections;
CREATE POLICY "daily_collections_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (
    public.get_app_role() IN (
      'accountant','auditor','ceo','admin','operations_manager',
      'accounting_assistant','wholesale_manager'
    )
    AND deleted_at IS NULL
  );

-- due_collections
DROP POLICY IF EXISTS "due_collections_soft_delete" ON public.due_collections;
CREATE POLICY "accountant_update" ON public.due_collections
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accountant')
  WITH CHECK (public.get_app_role() = 'accountant');

DROP POLICY IF EXISTS "due_collections_select" ON public.due_collections;
CREATE POLICY "due_collections_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (
    public.get_app_role() IN (
      'accountant','auditor','ceo','admin','operations_manager',
      'accounting_assistant','wholesale_manager'
    )
    AND deleted_at IS NULL
  );
