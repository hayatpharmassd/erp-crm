-- Training Video Engine: bucket + battlecard URL + rep view tracking for onboarding completion.

ALTER TABLE public.crm_product_battlecards
  ADD COLUMN IF NOT EXISTS training_video_url text;

COMMENT ON COLUMN public.crm_product_battlecards.training_video_url IS
  'External https URL, or storage object path inside bucket product_videos (first folder segment = product UUID).';

-- ----------------------------------------------------------------
-- Storage bucket — HQ training clips per SKU
-- ----------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product_videos',
  'product_videos',
  false,
  524288000,
  ARRAY[
    'video/mp4',
    'video/webm',
    'video/quicktime'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS product_videos_insert_admin ON storage.objects;
CREATE POLICY product_videos_insert_admin ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'product_videos'
    AND public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS product_videos_select_crm ON storage.objects;
CREATE POLICY product_videos_select_crm ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'product_videos'
    AND (
      private.can_access_hife_crm()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  );

DROP POLICY IF EXISTS product_videos_delete_admin ON storage.objects;
CREATE POLICY product_videos_delete_admin ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'product_videos'
    AND public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS product_videos_update_admin ON storage.objects;
CREATE POLICY product_videos_update_admin ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'product_videos'
    AND public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    bucket_id = 'product_videos'
    AND public.get_app_role() IN ('admin', 'ceo')
  );

-- ----------------------------------------------------------------
-- employee_video_views — onboarding training completion signals
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_video_views (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id            uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  battlecard_id          uuid NOT NULL REFERENCES public.crm_product_battlecards(id) ON DELETE CASCADE,
  last_position_seconds  integer NOT NULL DEFAULT 0 CHECK (last_position_seconds >= 0),
  completed_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, battlecard_id)
);

COMMENT ON TABLE public.employee_video_views IS
  'Tracks CRM battlecard training video progress per payroll employee for onboarding completion stats.';

CREATE INDEX IF NOT EXISTS idx_employee_video_views_employee ON public.employee_video_views (employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_video_views_battlecard ON public.employee_video_views (battlecard_id);

DROP TRIGGER IF EXISTS trg_employee_video_views_updated ON public.employee_video_views;
CREATE TRIGGER trg_employee_video_views_updated
  BEFORE UPDATE ON public.employee_video_views
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.employee_video_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS employee_video_views_select ON public.employee_video_views;
CREATE POLICY employee_video_views_select ON public.employee_video_views
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_video_views.employee_id
        AND e.profile_id = auth.uid()
    )
    OR private.can_manage_payroll_hr()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS employee_video_views_insert_own ON public.employee_video_views;
CREATE POLICY employee_video_views_insert_own ON public.employee_video_views
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_video_views.employee_id
        AND e.profile_id = auth.uid()
        AND e.deleted_at IS NULL
    )
  );

DROP POLICY IF EXISTS employee_video_views_update_own ON public.employee_video_views;
CREATE POLICY employee_video_views_update_own ON public.employee_video_views
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_video_views.employee_id
        AND e.profile_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = employee_video_views.employee_id
        AND e.profile_id = auth.uid()
    )
  );
