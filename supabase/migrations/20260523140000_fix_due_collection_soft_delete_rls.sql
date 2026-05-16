-- Due/daily collection soft-delete failed with:
--   "new row violates row-level security policy for table due_collections"
-- write_roles_update / accountant_update matched the UPDATE but their WITH CHECK
-- implied active rows only; soft-delete needs policies that allow deleted_at on the new row.

-- ----------------------------------------------------------------
-- due_collections: active-row edits only
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "write_roles_update" ON public.due_collections;
CREATE POLICY "write_roles_update" ON public.due_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  )
  WITH CHECK (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  );

DROP POLICY IF EXISTS "accountant_update" ON public.due_collections;
CREATE POLICY "accountant_update" ON public.due_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() = 'accountant'
  )
  WITH CHECK (
    deleted_at IS NULL
    AND public.get_app_role() = 'accountant'
  );

-- Soft-delete: new row must have deleted_at set
DROP POLICY IF EXISTS "due_collections_soft_delete" ON public.due_collections;
DROP POLICY IF EXISTS "due_collections_soft_delete_field" ON public.due_collections;

CREATE POLICY "due_collections_soft_delete" ON public.due_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accountant', 'admin')
  )
  WITH CHECK (
    deleted_at IS NOT NULL
    AND public.get_app_role() IN ('accountant', 'admin')
  );

CREATE POLICY "due_collections_soft_delete_field" ON public.due_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  )
  WITH CHECK (
    deleted_at IS NOT NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  );

-- ----------------------------------------------------------------
-- daily_collections: same split
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "write_roles_update" ON public.daily_collections;
CREATE POLICY "write_roles_update" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  )
  WITH CHECK (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  );

DROP POLICY IF EXISTS "accountant_update" ON public.daily_collections;
CREATE POLICY "accountant_update" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() = 'accountant'
  )
  WITH CHECK (
    deleted_at IS NULL
    AND public.get_app_role() = 'accountant'
  );

DROP POLICY IF EXISTS "daily_collections_soft_delete" ON public.daily_collections;
DROP POLICY IF EXISTS "daily_collections_soft_delete_field" ON public.daily_collections;

CREATE POLICY "daily_collections_soft_delete" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accountant', 'admin')
  )
  WITH CHECK (
    deleted_at IS NOT NULL
    AND public.get_app_role() IN ('accountant', 'admin')
  );

CREATE POLICY "daily_collections_soft_delete_field" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  )
  WITH CHECK (
    deleted_at IS NOT NULL
    AND public.get_app_role() IN ('accounting_assistant', 'wholesale_manager')
  );

-- ----------------------------------------------------------------
-- SECURITY DEFINER RPCs (reliable soft-delete if RLS still blocks client)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.soft_delete_due_collection(p_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role app_role;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;
  IF v_role NOT IN ('accountant', 'admin', 'accounting_assistant', 'wholesale_manager') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot delete due collections', v_role;
  END IF;

  UPDATE public.due_collections
     SET deleted_at = now(),
         deleted_by = auth.uid()
   WHERE id = p_id
     AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Due collection not found or already deleted';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.soft_delete_daily_collection(p_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role app_role;
BEGIN
  SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;
  IF v_role NOT IN ('accountant', 'admin', 'accounting_assistant', 'wholesale_manager') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot delete daily collections', v_role;
  END IF;

  UPDATE public.daily_collections
     SET deleted_at = now(),
         deleted_by = auth.uid()
   WHERE id = p_id
     AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Daily collection not found or already deleted';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.soft_delete_due_collection(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.soft_delete_due_collection(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION private.soft_delete_due_collection(uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.soft_delete_daily_collection(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.soft_delete_daily_collection(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION private.soft_delete_daily_collection(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_due_collection(p_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.soft_delete_due_collection(p_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_daily_collection(p_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.soft_delete_daily_collection(p_id);
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_due_collection(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.soft_delete_due_collection(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_due_collection(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.soft_delete_daily_collection(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.soft_delete_daily_collection(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_daily_collection(uuid) TO authenticated;
