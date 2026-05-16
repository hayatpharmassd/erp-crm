-- Rome Edition: profile vehicle & salary-fuel flags, vehicle_logs odometer trail,
-- fleet regulatory expiries + service tracking, performance fuel RPC by vehicle_type.
-- Runs after flexible_governance_fuel_assets + zero_cost fleet tables.

-- ── Rep vehicle type enum ───────────────────────────────────────────────────
DO $$
BEGIN
  CREATE TYPE public.rep_vehicle_type AS ENUM ('car', 'motorbike', 'none');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

-- ── Profiles ────────────────────────────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS fuel_included_in_salary boolean NOT NULL DEFAULT false;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS vehicle_type public.rep_vehicle_type NOT NULL DEFAULT 'none';

COMMENT ON COLUMN public.profiles.fuel_included_in_salary IS
  'When true (e.g. USD 500/mo all-in), hide performance fuel advance UIs; fuel is in salary.';

COMMENT ON COLUMN public.profiles.vehicle_type IS
  'Field vehicle class for weekly performance fuel: car USD 50, motorbike USD 15, none blocks advance.';

-- ── Vehicle odometer log (one row per rep per Juba day for daily lock) ──────
CREATE TABLE IF NOT EXISTS public.vehicle_logs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id         uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  vehicle_id         uuid REFERENCES public.fleet_vehicles (id) ON DELETE SET NULL,
  plan_date          date NOT NULL,
  odometer_reading   numeric(12, 2) NOT NULL,
  logged_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, plan_date)
);

CREATE INDEX IF NOT EXISTS idx_vehicle_logs_profile_day ON public.vehicle_logs (profile_id, plan_date DESC);

COMMENT ON TABLE public.vehicle_logs IS
  'Daily start odometer capture (Juba calendar day); smart-visit wizards require a row for today.';

INSERT INTO public.vehicle_logs (profile_id, vehicle_id, plan_date, odometer_reading, logged_at)
SELECT profile_id, vehicle_id, plan_date, odometer_reading, created_at
FROM public.field_start_day_logs
ON CONFLICT (profile_id, plan_date) DO NOTHING;

-- ── Fleet vehicles: fire extinguisher regulatory date ───────────────────────
ALTER TABLE public.fleet_vehicles
  ADD COLUMN IF NOT EXISTS fire_extinguisher_expiry date;

COMMENT ON COLUMN public.fleet_vehicles.fire_extinguisher_expiry IS
  'Portable extinguisher inspection / replacement due (Rome regulatory vault).';

UPDATE public.fleet_vehicles fv
SET fire_extinguisher_expiry = fa.expiry_date
FROM public.fleet_assets fa
WHERE fa.vehicle_id = fv.id
  AND fa.asset_kind = 'fire_extinguisher'
  AND fv.fire_extinguisher_expiry IS NULL;

-- ── fleet_assets: denormalised expiries + service odometer ──────────────────
ALTER TABLE public.fleet_assets
  ADD COLUMN IF NOT EXISTS insurance_expiry date,
  ADD COLUMN IF NOT EXISTS sticker_expiry date,
  ADD COLUMN IF NOT EXISTS fire_extinguisher_expiry date,
  ADD COLUMN IF NOT EXISTS last_service_km numeric(12, 2);

COMMENT ON COLUMN public.fleet_assets.last_service_km IS
  'Optional odometer snapshot when this regulatory line was last serviced (mirrors workshop record).';

UPDATE public.fleet_assets SET insurance_expiry = expiry_date WHERE asset_kind = 'insurance' AND insurance_expiry IS NULL;
UPDATE public.fleet_assets SET sticker_expiry = expiry_date WHERE asset_kind = 'sticker' AND sticker_expiry IS NULL;
UPDATE public.fleet_assets SET fire_extinguisher_expiry = expiry_date WHERE asset_kind = 'fire_extinguisher' AND fire_extinguisher_expiry IS NULL;

-- ── RLS: vehicle_logs ────────────────────────────────────────────────────────
ALTER TABLE public.vehicle_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS vehicle_logs_select ON public.vehicle_logs;
CREATE POLICY vehicle_logs_select ON public.vehicle_logs
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = vehicle_logs.profile_id
    )
  );

DROP POLICY IF EXISTS vehicle_logs_mutate_own ON public.vehicle_logs;
CREATE POLICY vehicle_logs_mutate_own ON public.vehicle_logs
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

-- ── RPC: weekly fuel by vehicle_type + salary-fuel gate ─────────────────────
CREATE OR REPLACE FUNCTION public.request_weekly_performance_fuel_advance(p_week_start date)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_exclude boolean;
  v_fuel_in_salary boolean;
  v_vtype public.rep_vehicle_type;
  v_amount numeric(10, 2);
  v_track text;
  v_vis int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Not authenticated');
  END IF;

  SELECT
    app_role,
    COALESCE(exclude_from_fuel_payout, false),
    COALESCE(fuel_included_in_salary, false),
    vehicle_type
  INTO v_role, v_exclude, v_fuel_in_salary, v_vtype
  FROM public.profiles
  WHERE id = v_uid;

  IF v_fuel_in_salary THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Fuel is included in your salary — weekly performance advance is not available.');
  END IF;

  IF v_exclude THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'This profile is excluded from weekly fuel payout.');
  END IF;

  IF v_role = 'marketing_representative' THEN
    v_track := 'med';
  ELSIF v_role = 'sales_representative' THEN
    v_track := 'sales';
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'Only Med or Sales reps may request this advance.');
  END IF;

  IF v_vtype = 'car' THEN
    v_amount := 50;
  ELSIF v_vtype = 'motorbike' THEN
    v_amount := 15;
  ELSE
    RETURN jsonb_build_object(
      'ok', false,
      'reason',
      'Set your vehicle type to Car or Motorbike (Users admin) before requesting weekly fuel.'
    );
  END IF;

  SELECT
    (SELECT count(*)::int FROM public.crm_pharmacy_smart_visits v
      WHERE v.profile_id = v_uid AND v.submitted_at >= now() - interval '7 days')
    + (SELECT count(*)::int FROM public.crm_doctor_smart_visits d
      WHERE d.profile_id = v_uid AND d.submitted_at >= now() - interval '7 days')
  INTO v_vis;

  IF COALESCE(v_vis, 0) < 1 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'Active check failed: log at least one pharmacy or doctor smart visit in the last 7 days.',
      'visit_count', COALESCE(v_vis, 0)
    );
  END IF;

  IF EXISTS (SELECT 1 FROM public.fuel_advances WHERE profile_id = v_uid AND week_start_date = p_week_start) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Advance already recorded for this week.', 'visit_count', v_vis);
  END IF;

  INSERT INTO public.fuel_advances (
    profile_id, week_start_date, amount_usd, rep_track, visit_count_snapshot, status
  ) VALUES (
    v_uid, p_week_start, v_amount, v_track, v_vis, 'approved'
  );

  RETURN jsonb_build_object('ok', true, 'amount_usd', v_amount, 'rep_track', v_track, 'visit_count', v_vis);
END;
$$;

REVOKE ALL ON FUNCTION public.request_weekly_performance_fuel_advance(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_weekly_performance_fuel_advance(date) TO authenticated, service_role;