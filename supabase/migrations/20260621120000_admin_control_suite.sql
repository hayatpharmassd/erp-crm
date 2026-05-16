-- Admin Control Suite: product marketing blocks, monthly rep targets,
-- onboarding deliverables + phase override, HR EWA visibility unchanged (UI only).

-- ----------------------------------------------------------------
-- 1. CRM product marketing content (links to public.products — app "crm_products")
-- ----------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.crm_product_marketing_kind AS ENUM (
    'key_message',
    'clinical_evidence',
    'objection_response'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.crm_product_marketing_blocks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id   uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  kind         public.crm_product_marketing_kind NOT NULL,
  title        text,
  body         text NOT NULL DEFAULT '',
  sort_order   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_product_marketing_blocks_product
  ON public.crm_product_marketing_blocks (product_id);

COMMENT ON TABLE public.crm_product_marketing_blocks IS
  'Marketing Content Manager: key messages, clinical proof, objection handlers per LTR SKU (products row).';

DROP TRIGGER IF EXISTS trg_crm_product_marketing_blocks_updated ON public.crm_product_marketing_blocks;
CREATE TRIGGER trg_crm_product_marketing_blocks_updated
  BEFORE UPDATE ON public.crm_product_marketing_blocks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.crm_product_marketing_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_product_marketing_blocks_select_crm ON public.crm_product_marketing_blocks;
CREATE POLICY crm_product_marketing_blocks_select_crm ON public.crm_product_marketing_blocks
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = crm_product_marketing_blocks.product_id
        AND p.deleted_at IS NULL
        AND p.is_active = true
        AND p.is_ltr_exclusive = true
        AND private.can_access_hife_crm()
    )
    OR public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_product_marketing_blocks_write_admin ON public.crm_product_marketing_blocks;
CREATE POLICY crm_product_marketing_blocks_write_admin ON public.crm_product_marketing_blocks
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'))
  WITH CHECK (public.get_app_role() IN ('admin', 'ceo'));

-- ----------------------------------------------------------------
-- 2. Monthly sales targets per rep (profile)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_monthly_targets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_month  date NOT NULL,
  target_amount numeric(18, 2) NOT NULL CHECK (target_amount >= 0),
  currency      public.currency NOT NULL DEFAULT 'USD',
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_monthly_targets_month_first CHECK (target_month = (date_trunc('month', target_month))::date),
  CONSTRAINT crm_monthly_targets_unique_month UNIQUE (profile_id, target_month)
);

CREATE INDEX IF NOT EXISTS idx_crm_monthly_targets_month ON public.crm_monthly_targets (target_month DESC);

COMMENT ON TABLE public.crm_monthly_targets IS
  'Target Center: org-set monthly quota per rep login (profile); surfaces in monthly strategic default.';

DROP TRIGGER IF EXISTS trg_crm_monthly_targets_updated ON public.crm_monthly_targets;
CREATE TRIGGER trg_crm_monthly_targets_updated
  BEFORE UPDATE ON public.crm_monthly_targets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.crm_monthly_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_monthly_targets_select_own ON public.crm_monthly_targets;
CREATE POLICY crm_monthly_targets_select_own ON public.crm_monthly_targets
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
  );

DROP POLICY IF EXISTS crm_monthly_targets_write_admin ON public.crm_monthly_targets;
CREATE POLICY crm_monthly_targets_write_admin ON public.crm_monthly_targets
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'))
  WITH CHECK (public.get_app_role() IN ('admin', 'ceo'));

-- ----------------------------------------------------------------
-- 3. Onboarding deliverables + phase override on employees
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS commercial_onboarding_phase_override smallint
    CHECK (
      commercial_onboarding_phase_override IS NULL
      OR (commercial_onboarding_phase_override >= 1 AND commercial_onboarding_phase_override <= 3)
    );

COMMENT ON COLUMN public.employees.commercial_onboarding_phase_override IS
  'When set (1–3), commercial_onboarding_phase_for_employee returns this instead of calendar bands; cleared when program completes.';

DO $$ BEGIN
  CREATE TYPE public.crm_onboarding_deliverable_kind AS ENUM (
    'territory_map_upload',
    'field_video_pitch',
    'phase_reflection_video'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.crm_onboarding_review_status AS ENUM (
    'pending_review',
    'approved',
    'needs_revision'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.crm_onboarding_deliverables (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id      uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  profile_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind             public.crm_onboarding_deliverable_kind NOT NULL,
  storage_path     text NOT NULL,
  original_filename text,
  mime_type        text,
  file_size_bytes  integer CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  phase_at_submit  smallint NOT NULL DEFAULT 1 CHECK (phase_at_submit >= 1 AND phase_at_submit <= 4),
  review_status    public.crm_onboarding_review_status NOT NULL DEFAULT 'pending_review',
  reviewed_at      timestamptz,
  reviewed_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_notes      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_onboarding_deliverables_employee ON public.crm_onboarding_deliverables (employee_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_crm_onboarding_deliverables_updated ON public.crm_onboarding_deliverables;
CREATE TRIGGER trg_crm_onboarding_deliverables_updated
  BEFORE UPDATE ON public.crm_onboarding_deliverables
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.crm_onboarding_deliverables ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_onboarding_deliverables_select ON public.crm_onboarding_deliverables;
CREATE POLICY crm_onboarding_deliverables_select ON public.crm_onboarding_deliverables
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR private.can_manage_payroll_hr()
    OR public.get_app_role() = 'admin'
    OR public.get_app_role() = 'ceo'
  );

DROP POLICY IF EXISTS crm_onboarding_deliverables_insert_own ON public.crm_onboarding_deliverables;
CREATE POLICY crm_onboarding_deliverables_insert_own ON public.crm_onboarding_deliverables
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = crm_onboarding_deliverables.employee_id
        AND e.profile_id = auth.uid()
        AND e.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS crm_onboarding_deliverables_update_hr ON public.crm_onboarding_deliverables;
CREATE POLICY crm_onboarding_deliverables_update_hr ON public.crm_onboarding_deliverables
  FOR UPDATE TO authenticated
  USING (
    private.can_manage_payroll_hr()
    OR public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    private.can_manage_payroll_hr()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

-- Phase RPC — honor override
CREATE OR REPLACE FUNCTION public.commercial_onboarding_phase_for_employee(p_employee_id uuid)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
    WHEN e.commercial_onboarding_completed_at IS NOT NULL THEN 4::smallint
    WHEN e.commercial_onboarding_phase_override IS NOT NULL THEN e.commercial_onboarding_phase_override::smallint
    WHEN e.commercial_onboarding_start_date IS NULL THEN NULL::smallint
    WHEN (CURRENT_DATE - e.commercial_onboarding_start_date) < 30 THEN 1::smallint
    WHEN (CURRENT_DATE - e.commercial_onboarding_start_date) < 60 THEN 2::smallint
    WHEN (CURRENT_DATE - e.commercial_onboarding_start_date) < 90 THEN 3::smallint
    ELSE 4::smallint
  END
  FROM public.employees e
  WHERE e.id = p_employee_id AND e.deleted_at IS NULL;
$$;

CREATE OR REPLACE FUNCTION public.commercial_onboarding_admin_advance_phase(p_employee_id uuid)
RETURNS smallint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_cal smallint;
  v_eff smallint;
BEGIN
  IF NOT private.can_manage_payroll_hr() THEN
    RAISE EXCEPTION 'Forbidden'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  IF v_emp.commercial_onboarding_completed_at IS NOT NULL THEN
    RETURN 4::smallint;
  END IF;

  IF v_emp.commercial_onboarding_start_date IS NULL THEN
    RAISE EXCEPTION 'Rep has no commercial onboarding start date';
  END IF;

  v_cal := CASE
    WHEN (CURRENT_DATE - v_emp.commercial_onboarding_start_date) < 30 THEN 1::smallint
    WHEN (CURRENT_DATE - v_emp.commercial_onboarding_start_date) < 60 THEN 2::smallint
    WHEN (CURRENT_DATE - v_emp.commercial_onboarding_start_date) < 90 THEN 3::smallint
    ELSE 4::smallint
  END;

  v_eff := COALESCE(v_emp.commercial_onboarding_phase_override, v_cal);

  IF v_eff >= 3 THEN
    UPDATE public.employees
    SET commercial_onboarding_completed_at = now(),
        commercial_onboarding_phase_override = NULL
    WHERE id = p_employee_id;
    RETURN 4::smallint;
  END IF;

  UPDATE public.employees
  SET commercial_onboarding_phase_override = (v_eff + 1)::smallint
  WHERE id = p_employee_id;

  RETURN (v_eff + 1)::smallint;
END;
$$;

REVOKE ALL ON FUNCTION public.commercial_onboarding_admin_advance_phase(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commercial_onboarding_admin_advance_phase(uuid) TO authenticated;

COMMENT ON FUNCTION public.commercial_onboarding_admin_advance_phase(uuid) IS
  'HR/admin: graduate rep to next onboarding phase (or complete if already phase 3).';

-- ----------------------------------------------------------------
-- 4. Storage bucket — onboarding deliverables (videos / maps)
-- ----------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'onboarding-deliverables',
  'onboarding-deliverables',
  false,
  104857600,
  ARRAY[
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'image/png',
    'image/jpeg',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS onboarding_deliverables_insert_own ON storage.objects;
CREATE POLICY onboarding_deliverables_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'onboarding-deliverables'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS onboarding_deliverables_select_own ON storage.objects;
CREATE POLICY onboarding_deliverables_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'onboarding-deliverables'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR private.can_manage_payroll_hr()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  );

DROP POLICY IF EXISTS onboarding_deliverables_delete_own ON storage.objects;
CREATE POLICY onboarding_deliverables_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'onboarding-deliverables'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
