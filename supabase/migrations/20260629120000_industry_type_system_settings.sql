-- Industry toggle: decouple business mode from core ledger (PHARMA | FMCG | INDUSTRIAL | WHOLESALE).
ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS industry_type text NOT NULL DEFAULT 'WHOLESALE'
  CONSTRAINT system_settings_industry_type_check
    CHECK (industry_type IN ('WHOLESALE', 'PHARMA', 'FMCG', 'INDUSTRIAL'));

COMMENT ON COLUMN public.system_settings.industry_type IS
  'Business mode for dynamic modules, sidebar nav, and invoice grid columns. Core journal/ledger stays industry-agnostic.';

-- Align existing pharma deployments.
UPDATE public.system_settings
SET industry_type = 'PHARMA'
WHERE id = 1
  AND industry_type = 'WHOLESALE'
  AND (
    COALESCE((modules_enabled->>'pharma_erp')::boolean, false)
    OR COALESCE((modules_enabled->>'pharma')::boolean, false)
  );
