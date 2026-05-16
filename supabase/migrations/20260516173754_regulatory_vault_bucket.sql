-- Private storage bucket for regulatory documents (CTD dossiers, CoA, MA letters).
-- Upload roles: admin, ceo, wholesale_manager, accountant, store_manager, operations_manager.
-- Read roles: above + auditor (read-only oversight).
-- Delete: admin / ceo only.
-- 50 MiB limit; accepts PDF, common image formats, and Word/Excel for submissions.

-- ── 1. Bucket ──────────────────────────────────────────────────────────────
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'regulatory-vault',
  'regulatory-vault',
  false,
  52428800,
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/tiff',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- ── 2. RLS policies on storage.objects ────────────────────────────────────

-- READ: privileged regulatory roles (auditor included for oversight)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'regulatory_vault_select'
  ) THEN
    CREATE POLICY "regulatory_vault_select" ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'regulatory-vault'
        AND public.get_app_role() IN (
          'admin', 'ceo', 'wholesale_manager', 'accountant',
          'auditor', 'store_manager', 'operations_manager'
        )
      );
  END IF;
END $$;

-- INSERT (upload / upsert): write-capable regulatory roles
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'regulatory_vault_insert'
  ) THEN
    CREATE POLICY "regulatory_vault_insert" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'regulatory-vault'
        AND public.get_app_role() IN (
          'admin', 'ceo', 'wholesale_manager', 'accountant',
          'store_manager', 'operations_manager'
        )
      );
  END IF;
END $$;

-- UPDATE (needed for upsert: true in uploadRegulatoryDocument)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'regulatory_vault_update'
  ) THEN
    CREATE POLICY "regulatory_vault_update" ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'regulatory-vault'
        AND public.get_app_role() IN (
          'admin', 'ceo', 'wholesale_manager', 'accountant',
          'store_manager', 'operations_manager'
        )
      )
      WITH CHECK (
        bucket_id = 'regulatory-vault'
        AND public.get_app_role() IN (
          'admin', 'ceo', 'wholesale_manager', 'accountant',
          'store_manager', 'operations_manager'
        )
      );
  END IF;
END $$;

-- DELETE: admin / ceo only
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'regulatory_vault_delete'
  ) THEN
    CREATE POLICY "regulatory_vault_delete" ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'regulatory-vault'
        AND public.get_app_role() IN ('admin', 'ceo')
      );
  END IF;
END $$;
