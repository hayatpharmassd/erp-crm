-- Admin facility graph governance + weekly/monthly strategic reporting (Africa/Juba rhythm).

-- ---------------------------------------------------------------------------
-- 1. Weekly Friday-style field review (coverage roll-up + qualitative captures)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_weekly_field_reviews (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  week_start_date      date NOT NULL,
  status               text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  compiled_snapshot    jsonb NOT NULL DEFAULT '{}'::jsonb,
  wins                 text[] NOT NULL DEFAULT '{}',
  challenges           text[] NOT NULL DEFAULT '{}',
  next_week_action_plan text NOT NULL DEFAULT '',
  submitted_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_weekly_field_reviews_unique_week UNIQUE (profile_id, week_start_date),
  CONSTRAINT crm_weekly_field_reviews_submit_requires CHECK (
    status = 'draft'
    OR (
      cardinality(wins) >= 3
      AND cardinality(challenges) >= 3
      AND length(trim(next_week_action_plan)) >= 12
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_crm_weekly_field_reviews_profile_week
  ON public.crm_weekly_field_reviews (profile_id, week_start_date DESC);

COMMENT ON TABLE public.crm_weekly_field_reviews IS
  'Friday-style weekly review — compiled pharmacy/doctor coverage signals plus wins, challenges, next-week plan.';

DROP TRIGGER IF EXISTS trg_crm_weekly_field_reviews_updated ON public.crm_weekly_field_reviews;
CREATE TRIGGER trg_crm_weekly_field_reviews_updated
  BEFORE UPDATE ON public.crm_weekly_field_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. Monthly strategic narrative + KPI capture for manager roll-ups
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_monthly_strategic_reports (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id                 uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  report_month               date NOT NULL,
  status                     text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  market_share_insights      text NOT NULL DEFAULT '',
  strategic_recommendations  text NOT NULL DEFAULT '',
  sales_actual               numeric(14, 2),
  sales_target               numeric(14, 2),
  key_accounts_performance   jsonb NOT NULL DEFAULT '[]'::jsonb,
  compiled_pulse             jsonb NOT NULL DEFAULT '{}'::jsonb,
  submitted_at               timestamptz,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_monthly_strategic_reports_unique_month UNIQUE (profile_id, report_month),
  CONSTRAINT crm_monthly_strategic_reports_submit_requires CHECK (
    status = 'draft'
    OR (
      length(trim(market_share_insights)) >= 20
      AND length(trim(strategic_recommendations)) >= 20
      AND sales_actual IS NOT NULL
      AND sales_target IS NOT NULL
      AND sales_target > 0
      AND jsonb_typeof(key_accounts_performance) = 'array'
      AND jsonb_array_length(key_accounts_performance) >= 1
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_crm_monthly_strategic_reports_profile_month
  ON public.crm_monthly_strategic_reports (profile_id, report_month DESC);

COMMENT ON TABLE public.crm_monthly_strategic_reports IS
  'Monthly strategic memo — share narrative, targets vs actuals, key-account commentary; compiled_pulse caches evening rollup sums.';

DROP TRIGGER IF EXISTS trg_crm_monthly_strategic_reports_updated ON public.crm_monthly_strategic_reports;
CREATE TRIGGER trg_crm_monthly_strategic_reports_updated
  BEFORE UPDATE ON public.crm_monthly_strategic_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. RLS — mirror daily operating tables (field owns; exec oversight reads)
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_weekly_field_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_monthly_strategic_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_weekly_field_reviews_rw ON public.crm_weekly_field_reviews;
CREATE POLICY crm_weekly_field_reviews_select ON public.crm_weekly_field_reviews
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
  );

CREATE POLICY crm_weekly_field_reviews_insert ON public.crm_weekly_field_reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

CREATE POLICY crm_weekly_field_reviews_update ON public.crm_weekly_field_reviews
  FOR UPDATE TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

CREATE POLICY crm_weekly_field_reviews_delete ON public.crm_weekly_field_reviews
  FOR DELETE TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'));

DROP POLICY IF EXISTS crm_monthly_strategic_reports_rw ON public.crm_monthly_strategic_reports;
CREATE POLICY crm_monthly_strategic_reports_select ON public.crm_monthly_strategic_reports
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
  );

CREATE POLICY crm_monthly_strategic_reports_insert ON public.crm_monthly_strategic_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

CREATE POLICY crm_monthly_strategic_reports_update ON public.crm_monthly_strategic_reports
  FOR UPDATE TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

CREATE POLICY crm_monthly_strategic_reports_delete ON public.crm_monthly_strategic_reports
  FOR DELETE TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'));
