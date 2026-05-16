-- Flexible governance: performance-linked fuel advances, start-day odometer, fleet asset vault + audits.

-- ── Profiles: high-earner rep excluded from weekly fuel payout ─────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS exclude_from_fuel_payout boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.exclude_from_fuel_payout IS
  'When true (e.g. fixed high monthly package), weekly performance fuel advance is blocked.';

-- ── Weekly performance fuel advances (Med $50 / Sales $15) ───────────────────
CREATE TABLE IF NOT EXISTS public.fuel_advances (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id            uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  week_start_date       date NOT NULL,
  amount_usd            numeric(10, 2) NOT NULL,
  rep_track             text NOT NULL CHECK (rep_track IN ('med', 'sales')),
  visit_count_snapshot  int NOT NULL DEFAULT 0,
  status                text NOT NULL DEFAULT 'approved'
    CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  rejection_reason      text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, week_start_date)
);

CREATE INDEX IF NOT EXISTS idx_fuel_advances_profile_week ON public.fuel_advances (profile_id, week_start_date DESC);

COMMENT ON TABLE public.fuel_advances IS
  'Weekly performance advance: Med reps $50, Sales reps $15, requires ≥1 smart visit in trailing 7 days unless excluded.';

-- ── Mandatory start-day odometer (Juba calendar day) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.field_start_day_logs (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id         uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  plan_date          date NOT NULL,
  vehicle_id         uuid REFERENCES public.fleet_vehicles (id) ON DELETE SET NULL,
  odometer_reading   numeric(12, 2) NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, plan_date)
);

CREATE INDEX IF NOT EXISTS idx_field_start_day_profile ON public.field_start_day_logs (profile_id, plan_date DESC);

COMMENT ON TABLE public.field_start_day_logs IS
  'Morning “Start Day” odometer capture; drives service-due signal vs fleet_vehicles.last_service_km.';

-- ── Fleet asset vault (insurance, sticker, fire extinguisher) ────────────────
CREATE TABLE IF NOT EXISTS public.fleet_assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id    uuid NOT NULL REFERENCES public.fleet_vehicles (id) ON DELETE CASCADE,
  asset_kind    text NOT NULL CHECK (asset_kind IN ('insurance', 'sticker', 'fire_extinguisher')),
  label         text,
  expiry_date   date NOT NULL,
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vehicle_id, asset_kind)
);

CREATE INDEX IF NOT EXISTS idx_fleet_assets_vehicle ON public.fleet_assets (vehicle_id);
CREATE INDEX IF NOT EXISTS idx_fleet_assets_expiry ON public.fleet_assets (expiry_date);

-- ── Manager audit trail: photo resets expiry clock ───────────────────────────
CREATE TABLE IF NOT EXISTS public.fleet_asset_audits (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fleet_asset_id     uuid NOT NULL REFERENCES public.fleet_assets (id) ON DELETE CASCADE,
  manager_profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  photo_base64       text NOT NULL,
  new_expiry_date    date NOT NULL,
  note               text,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fleet_asset_audits_asset ON public.fleet_asset_audits (fleet_asset_id, created_at DESC);

COMMENT ON COLUMN public.fleet_asset_audits.photo_base64 IS
  'Evidence image (PNG/JPEG as base64); resets fleet_assets.expiry_date to new_expiry_date.';

-- ── RPC: request weekly advance (active = ≥1 visit in last 7 days) ─────────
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
  v_amount numeric(10, 2);
  v_track text;
  v_vis int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Not authenticated');
  END IF;

  SELECT app_role, COALESCE(exclude_from_fuel_payout, false)
  INTO v_role, v_exclude
  FROM public.profiles WHERE id = v_uid;

  IF v_exclude THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'This profile is excluded from weekly fuel payout.');
  END IF;

  IF v_role = 'marketing_representative' THEN
    v_amount := 50;
    v_track := 'med';
  ELSIF v_role = 'sales_representative' THEN
    v_amount := 15;
    v_track := 'sales';
  ELSE
    RETURN jsonb_build_object('ok', false, 'reason', 'Only Med or Sales reps may request this advance.');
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

-- ── RLS ──────────────────────────────────────────────────────────────────────
ALTER TABLE public.fuel_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.field_start_day_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fleet_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fleet_asset_audits ENABLE ROW LEVEL SECURITY;

CREATE POLICY fuel_advances_select ON public.fuel_advances
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = fuel_advances.profile_id
    )
  );

CREATE POLICY field_start_day_select ON public.field_start_day_logs
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = field_start_day_logs.profile_id
    )
  );

CREATE POLICY field_start_day_upsert_own ON public.field_start_day_logs
  FOR ALL TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY fleet_assets_select ON public.fleet_assets
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fleet_vehicles fv
      WHERE fv.id = fleet_assets.vehicle_id
        AND (
          fv.assigned_profile_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo', 'hr_admin'))
          OR EXISTS (
            SELECT 1 FROM public.profiles me
            JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
            WHERE me.id = auth.uid()
              AND me.app_role IN ('wholesale_manager', 'operations_manager')
              AND rep.id = fv.assigned_profile_id
          )
        )
    )
  );

CREATE POLICY fleet_assets_write_admin ON public.fleet_assets
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo')));

CREATE POLICY fleet_assets_write_manager ON public.fleet_assets
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.fleet_vehicles fv
      JOIN public.profiles rep ON rep.id = fv.assigned_profile_id
      JOIN public.profiles me ON me.id = auth.uid()
      WHERE fv.id = fleet_assets.vehicle_id
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.field_manager_profile_id = me.id
    )
  );

CREATE POLICY fleet_assets_update_manager ON public.fleet_assets
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fleet_vehicles fv
      JOIN public.profiles rep ON rep.id = fv.assigned_profile_id
      JOIN public.profiles me ON me.id = auth.uid()
      WHERE fv.id = fleet_assets.vehicle_id
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.field_manager_profile_id = me.id
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.fleet_vehicles fv
      JOIN public.profiles rep ON rep.id = fv.assigned_profile_id
      JOIN public.profiles me ON me.id = auth.uid()
      WHERE fv.id = fleet_assets.vehicle_id
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.field_manager_profile_id = me.id
    )
  );

CREATE POLICY fleet_asset_audits_select ON public.fleet_asset_audits
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.fleet_assets fa
      JOIN public.fleet_vehicles fv ON fv.id = fa.vehicle_id
      WHERE fa.id = fleet_asset_audits.fleet_asset_id
        AND (
          fv.assigned_profile_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
          OR EXISTS (
            SELECT 1 FROM public.profiles me
            JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
            WHERE me.id = auth.uid()
              AND me.app_role IN ('wholesale_manager', 'operations_manager')
              AND rep.id = fv.assigned_profile_id
          )
        )
    )
  );

CREATE POLICY fleet_asset_audits_insert_manager ON public.fleet_asset_audits
  FOR INSERT TO authenticated
  WITH CHECK (
    manager_profile_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles me
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager', 'admin', 'ceo')
    )
  );
