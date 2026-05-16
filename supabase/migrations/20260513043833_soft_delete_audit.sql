-- Soft delete columns for mutable tables
ALTER TABLE daily_collections
  ADD COLUMN IF NOT EXISTS deleted_at  timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS deleted_by  uuid        DEFAULT NULL REFERENCES auth.users(id);

ALTER TABLE due_collections
  ADD COLUMN IF NOT EXISTS deleted_at  timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS deleted_by  uuid        DEFAULT NULL REFERENCES auth.users(id);

-- Update RLS SELECT policies to exclude soft-deleted rows

-- daily_collections
DROP POLICY IF EXISTS "daily_collections_select" ON daily_collections;
CREATE POLICY "daily_collections_select" ON daily_collections
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      (auth.jwt() ->> 'app_role') IN ('accountant','auditor','ceo','admin','operations_manager')
      OR submitted_by = auth.uid()
    )
  );

-- due_collections
DROP POLICY IF EXISTS "due_collections_select" ON due_collections;
CREATE POLICY "due_collections_select" ON due_collections
  FOR SELECT USING (
    auth.uid() IS NOT NULL
    AND deleted_at IS NULL
    AND (
      (auth.jwt() ->> 'app_role') IN ('accountant','auditor','ceo','admin','operations_manager')
      OR collected_by = auth.uid()
    )
  );

-- Soft-delete UPDATE policies (AA/WM own rows; accountant/admin any row)
DROP POLICY IF EXISTS "daily_collections_soft_delete" ON daily_collections;
CREATE POLICY "daily_collections_soft_delete" ON daily_collections
  FOR UPDATE USING (
    auth.uid() IS NOT NULL
    AND (
      (auth.jwt() ->> 'app_role') IN ('accountant','admin')
      OR (
        (auth.jwt() ->> 'app_role') IN ('accounting_assistant','wholesale_manager')
        AND submitted_by = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "due_collections_soft_delete" ON due_collections;
CREATE POLICY "due_collections_soft_delete" ON due_collections
  FOR UPDATE USING (
    auth.uid() IS NOT NULL
    AND (
      (auth.jwt() ->> 'app_role') IN ('accountant','admin')
      OR (
        (auth.jwt() ->> 'app_role') IN ('accounting_assistant','wholesale_manager')
        AND collected_by = auth.uid()
      )
    )
  );
