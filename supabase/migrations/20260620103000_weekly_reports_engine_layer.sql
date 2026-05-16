-- HIFE Engine — weekly_reports canonical table (rolling period anchor), text narratives, RLS refresh.

-- ---------------------------------------------------------------------------
-- 1. Rename legacy CRM weekly table → weekly_reports (canonical engine name)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.crm_weekly_field_reviews') IS NOT NULL
     AND to_regclass('public.weekly_reports') IS NULL THEN
    ALTER TABLE public.crm_weekly_field_reviews RENAME TO weekly_reports;
  END IF;
END $$;

-- Fresh environments (no legacy table): create full shape
CREATE TABLE IF NOT EXISTS public.weekly_reports (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  period_end_date      date NOT NULL,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  compiled_snapshot    jsonb NOT NULL DEFAULT '{}'::jsonb,
  wins                 text NOT NULL DEFAULT '',
  challenges           text NOT NULL DEFAULT '',
  next_week_plan       text NOT NULL DEFAULT '',
  submitted_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weekly_reports_unique_period UNIQUE (profile_id, period_end_date)
);

COMMENT ON TABLE public.weekly_reports IS
  'Rolling Friday-style review — analytics compile for the 7-day window ending period_end_date (Africa/Juba calendar day); wins/challenges/next_week_plan are narrative captures.';

-- ---------------------------------------------------------------------------
-- 2. Migrate legacy columns → rolling anchor + plain-text fields
-- ---------------------------------------------------------------------------
ALTER TABLE public.weekly_reports DROP CONSTRAINT IF EXISTS crm_weekly_field_reviews_submit_requires;
ALTER TABLE public.weekly_reports DROP CONSTRAINT IF EXISTS weekly_reports_submit_requires;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'weekly_reports' AND column_name = 'week_start_date'
  ) THEN
    ALTER TABLE public.weekly_reports ADD COLUMN IF NOT EXISTS period_end_date date;
    UPDATE public.weekly_reports SET period_end_date = week_start_date + 6 WHERE period_end_date IS NULL;
    ALTER TABLE public.weekly_reports DROP CONSTRAINT IF EXISTS crm_weekly_field_reviews_unique_week;
    ALTER TABLE public.weekly_reports DROP COLUMN week_start_date;
    ALTER TABLE public.weekly_reports ALTER COLUMN period_end_date SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'weekly_reports_unique_period'
  ) THEN
    ALTER TABLE public.weekly_reports ADD CONSTRAINT weekly_reports_unique_period UNIQUE (profile_id, period_end_date);
  END IF;
END $$;

-- wins / challenges: text[] → text (newline-preserving narrative)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'weekly_reports'
      AND c.column_name = 'wins' AND c.data_type = 'ARRAY'
  ) THEN
    ALTER TABLE public.weekly_reports ADD COLUMN wins_text text NOT NULL DEFAULT '';
    UPDATE public.weekly_reports SET wins_text = array_to_string(wins, E'\n');
    ALTER TABLE public.weekly_reports DROP COLUMN wins;
    ALTER TABLE public.weekly_reports RENAME COLUMN wins_text TO wins;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'weekly_reports'
      AND c.column_name = 'challenges' AND c.data_type = 'ARRAY'
  ) THEN
    ALTER TABLE public.weekly_reports ADD COLUMN challenges_text text NOT NULL DEFAULT '';
    UPDATE public.weekly_reports SET challenges_text = array_to_string(challenges, E'\n');
    ALTER TABLE public.weekly_reports DROP COLUMN challenges;
    ALTER TABLE public.weekly_reports RENAME COLUMN challenges_text TO challenges;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'weekly_reports' AND column_name = 'next_week_action_plan'
  ) THEN
    ALTER TABLE public.weekly_reports RENAME COLUMN next_week_action_plan TO next_week_plan;
  END IF;
END $$;

ALTER TABLE public.weekly_reports ALTER COLUMN wins SET DEFAULT '';
ALTER TABLE public.weekly_reports ALTER COLUMN challenges SET DEFAULT '';
ALTER TABLE public.weekly_reports ALTER COLUMN next_week_plan SET DEFAULT '';

ALTER TABLE public.weekly_reports ADD CONSTRAINT weekly_reports_submit_requires CHECK (
  status = 'draft'
  OR (
    length(trim(wins)) >= 24
    AND length(trim(challenges)) >= 24
    AND length(trim(next_week_plan)) >= 24
  )
);

DROP TRIGGER IF EXISTS trg_crm_weekly_field_reviews_updated ON public.weekly_reports;
DROP TRIGGER IF EXISTS trg_weekly_reports_updated ON public.weekly_reports;
CREATE TRIGGER trg_weekly_reports_updated
  BEFORE UPDATE ON public.weekly_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP INDEX IF EXISTS idx_crm_weekly_field_reviews_profile_week;
CREATE INDEX IF NOT EXISTS idx_weekly_reports_profile_period
  ON public.weekly_reports (profile_id, period_end_date DESC);

ALTER TABLE public.weekly_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_weekly_field_reviews_select ON public.weekly_reports;
DROP POLICY IF EXISTS crm_weekly_field_reviews_insert ON public.weekly_reports;
DROP POLICY IF EXISTS crm_weekly_field_reviews_update ON public.weekly_reports;
DROP POLICY IF EXISTS crm_weekly_field_reviews_delete ON public.weekly_reports;
DROP POLICY IF EXISTS weekly_reports_select ON public.weekly_reports;
DROP POLICY IF EXISTS weekly_reports_insert ON public.weekly_reports;
DROP POLICY IF EXISTS weekly_reports_update ON public.weekly_reports;
DROP POLICY IF EXISTS weekly_reports_delete ON public.weekly_reports;

CREATE POLICY weekly_reports_select ON public.weekly_reports
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
  );

CREATE POLICY weekly_reports_insert ON public.weekly_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

CREATE POLICY weekly_reports_update ON public.weekly_reports
  FOR UPDATE TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

CREATE POLICY weekly_reports_delete ON public.weekly_reports
  FOR DELETE TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'));
