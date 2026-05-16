-- PM / field feedback captured from the app sidebar.

CREATE TABLE IF NOT EXISTS public.system_improvements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  note        text NOT NULL CHECK (char_length(trim(note)) >= 3),
  page_path   text,
  app_role    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_system_improvements_created
  ON public.system_improvements (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_system_improvements_profile
  ON public.system_improvements (profile_id);

COMMENT ON TABLE public.system_improvements IS
  'Product / UX feedback submitted via the sidebar (PM review, field notes).';

ALTER TABLE public.system_improvements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS system_improvements_insert_own ON public.system_improvements;
CREATE POLICY system_improvements_insert_own ON public.system_improvements
  FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid());

DROP POLICY IF EXISTS system_improvements_select ON public.system_improvements;
CREATE POLICY system_improvements_select ON public.system_improvements
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
  );

GRANT SELECT, INSERT ON public.system_improvements TO authenticated;
