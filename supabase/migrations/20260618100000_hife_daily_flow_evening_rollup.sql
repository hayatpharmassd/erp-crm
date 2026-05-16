-- Daily Operating Flow — morning plan, evening rollup aggregation, follow-up due dates,
-- manager-visible scores on profiles (Daily_Operating_Flow.txt §4 / monthly outputs).

-- ---------------------------------------------------------------------------
-- 1. Morning setup (top 5 priorities, goals)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_daily_field_plan (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id           uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_date            date NOT NULL DEFAULT (timezone('Africa/Juba', now()))::date,
  priority_visits      jsonb NOT NULL DEFAULT '[]'::jsonb,
  goal_calls           smallint NOT NULL DEFAULT 10 CHECK (goal_calls >= 0 AND goal_calls <= 40),
  goal_orders          smallint NOT NULL DEFAULT 3 CHECK (goal_orders >= 0 AND goal_orders <= 50),
  goal_activations     smallint NOT NULL DEFAULT 2 CHECK (goal_activations >= 0 AND goal_activations <= 30),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_daily_field_plan_priority_array CHECK (jsonb_typeof(priority_visits) = 'array'),
  CONSTRAINT crm_daily_field_plan_priority_max_5 CHECK (jsonb_array_length(priority_visits) <= 5),
  CONSTRAINT crm_daily_field_plan_unique_day UNIQUE (profile_id, plan_date)
);

CREATE INDEX IF NOT EXISTS idx_crm_daily_field_plan_profile_date
  ON public.crm_daily_field_plan (profile_id, plan_date DESC);

COMMENT ON TABLE public.crm_daily_field_plan IS
  'Morning setup — top priority visits (≤5 JSON refs), daily goals for calls / orders / activations.';

CREATE OR REPLACE FUNCTION public.touch_crm_daily_field_plan()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;

DROP TRIGGER IF EXISTS trg_crm_daily_field_plan_updated ON public.crm_daily_field_plan;
CREATE TRIGGER trg_crm_daily_field_plan_updated
  BEFORE UPDATE ON public.crm_daily_field_plan
  FOR EACH ROW EXECUTE FUNCTION public.touch_crm_daily_field_plan();

-- ---------------------------------------------------------------------------
-- 2. Evening rollup submission + aggregated snapshot for managers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_daily_evening_rollups (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id             uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rollup_date            date NOT NULL DEFAULT (timezone('Africa/Juba', now()))::date,
  aggregated_snapshot    jsonb NOT NULL DEFAULT '{}'::jsonb,
  pharmacy_visit_ids     uuid[] NOT NULL DEFAULT '{}'::uuid[],
  doctor_visit_ids       uuid[] NOT NULL DEFAULT '{}'::uuid[],
  submitted_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_daily_evening_rollups_unique_day UNIQUE (profile_id, rollup_date)
);

CREATE INDEX IF NOT EXISTS idx_crm_daily_evening_rollups_profile_date
  ON public.crm_daily_evening_rollups (profile_id, rollup_date DESC);

COMMENT ON TABLE public.crm_daily_evening_rollups IS
  'Evening reporting — merged pharmacy/doctor smart visit summaries for the local day; drives manager scores.';

-- ---------------------------------------------------------------------------
-- 3. Follow-up due date from doctor wizard next_visit_plan
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_doctor_smart_visits
  ADD COLUMN IF NOT EXISTS follow_up_due_date date;

COMMENT ON COLUMN public.crm_doctor_smart_visits.follow_up_due_date IS
  'Computed from next_visit_plan.next_visit_days + visit submitted_at (Africa/Juba calendar day).';

CREATE OR REPLACE FUNCTION public.set_doctor_smart_visit_follow_up_due()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_days integer;
BEGIN
  BEGIN
    v_days := COALESCE((NEW.next_visit_plan->>'next_visit_days')::integer, 14);
  EXCEPTION WHEN OTHERS THEN
    v_days := 14;
  END;
  IF v_days < 1 THEN v_days := 1; END IF;
  IF v_days > 180 THEN v_days := 180; END IF;

  NEW.follow_up_due_date := ((NEW.submitted_at AT TIME ZONE 'Africa/Juba')::date + v_days);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_doctor_smart_visit_follow_up ON public.crm_doctor_smart_visits;
CREATE TRIGGER trg_doctor_smart_visit_follow_up
  BEFORE INSERT OR UPDATE OF next_visit_plan, submitted_at
  ON public.crm_doctor_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.set_doctor_smart_visit_follow_up_due();

-- Backfill existing rows (best-effort)
UPDATE public.crm_doctor_smart_visits v
SET follow_up_due_date = ((v.submitted_at AT TIME ZONE 'Africa/Juba')::date +
  LEAST(180, GREATEST(1, COALESCE((v.next_visit_plan->>'next_visit_days')::integer, 14))))
WHERE v.follow_up_due_date IS NULL;

CREATE INDEX IF NOT EXISTS idx_crm_doctor_smart_visits_follow_up
  ON public.crm_doctor_smart_visits (profile_id, follow_up_due_date)
  WHERE follow_up_due_date IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. Manager dashboard scores on profiles (updated by evening submission)
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS rep_performance_score numeric(6, 2),
  ADD COLUMN IF NOT EXISTS territory_health_score numeric(6, 2),
  ADD COLUMN IF NOT EXISTS field_scores_updated_at timestamptz;

COMMENT ON COLUMN public.profiles.rep_performance_score IS
  'Rolling signal from evening rollup submissions — execution intensity vs goals.';
COMMENT ON COLUMN public.profiles.territory_health_score IS
  'Rolling signal from pharmacy stock/expiry signals aggregated in evening rollup.';
COMMENT ON COLUMN public.profiles.field_scores_updated_at IS
  'Last time evening rollup refreshed commercial scores for this login.';

-- ---------------------------------------------------------------------------
-- 5. SECURITY DEFINER — apply scores after rollup upsert
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_evening_rollup_profile_scores()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  j jsonb;
  v_health numeric;
  v_rep numeric;
  pv integer;
  dv integer;
  stock_n integer;
  exp_n integer;
  ord_n integer;
BEGIN
  j := NEW.aggregated_snapshot;

  pv := COALESCE((j->>'pharmacy_visits')::integer, 0);
  dv := COALESCE((j->>'doctor_visits')::integer, 0);
  stock_n := COALESCE((j->>'stock_issue_count')::integer, 0);
  exp_n := COALESCE((j->>'expiry_risk_count')::integer, 0);
  ord_n := COALESCE((j->>'orders_placed')::integer, 0);

  -- Territory health: penalize stock/expiry churn; reward pharmacy audits when visits occurred
  v_health := 100::numeric - LEAST(75::numeric, stock_n * 11::numeric + exp_n * 8::numeric);
  IF pv >= 1 THEN
    v_health := v_health + LEAST(12::numeric, pv * 4::numeric);
  END IF;
  IF dv >= 1 THEN
    v_health := v_health + LEAST(8::numeric, dv * 2::numeric);
  END IF;
  v_health := LEAST(100::numeric, GREATEST(12::numeric, v_health));

  -- Rep performance: volume + wins vs idle days
  v_rep := 22::numeric + pv * 13::numeric + dv * 17::numeric + ord_n * 9::numeric;
  IF pv + dv < 1 THEN
    v_rep := GREATEST(8::numeric, v_rep - 25::numeric);
  END IF;
  v_rep := LEAST(100::numeric, GREATEST(8::numeric, v_rep));

  UPDATE public.profiles
  SET
    territory_health_score = ROUND(v_health, 2),
    rep_performance_score = ROUND(v_rep, 2),
    field_scores_updated_at = now()
  WHERE id = NEW.profile_id;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_evening_rollup_profile_scores() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_evening_rollup_scores ON public.crm_daily_evening_rollups;
CREATE TRIGGER trg_evening_rollup_scores
  AFTER INSERT OR UPDATE OF aggregated_snapshot ON public.crm_daily_evening_rollups
  FOR EACH ROW
  EXECUTE FUNCTION public.apply_evening_rollup_profile_scores();

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_daily_field_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_daily_evening_rollups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_daily_field_plan_own ON public.crm_daily_field_plan;
CREATE POLICY crm_daily_field_plan_own ON public.crm_daily_field_plan
  FOR ALL TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'operations_manager')
  )
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_daily_evening_rollups_own ON public.crm_daily_evening_rollups;
CREATE POLICY crm_daily_evening_rollups_own ON public.crm_daily_evening_rollups
  FOR ALL TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo', 'operations_manager')
  )
  WITH CHECK (
    profile_id = auth.uid()
    OR public.get_app_role() IN ('admin', 'ceo')
  );
