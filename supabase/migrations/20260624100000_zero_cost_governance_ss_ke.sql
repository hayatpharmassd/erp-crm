-- Zero-cost governance: fleet (SS/KE), fuel voucher integrity, HR contract signatures, manager action digest.

-- ── Fleet vehicles ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.fleet_vehicles (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code          text NOT NULL CHECK (country_code IN ('SS', 'KE')),
  label                 text NOT NULL,
  plate                 text,
  assigned_profile_id   uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  last_odometer_km      numeric(12, 2),
  last_service_km       numeric(12, 2),
  insurance_expiry      date,
  sticker_expiry        date,
  notes                 text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fleet_vehicles_assigned ON public.fleet_vehicles (assigned_profile_id)
  WHERE assigned_profile_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fleet_vehicles_country ON public.fleet_vehicles (country_code);

COMMENT ON TABLE public.fleet_vehicles IS 'Field fleet registry — South Sudan & Kenya governance.';
COMMENT ON COLUMN public.fleet_vehicles.last_service_km IS 'Odometer reading at last scheduled service.';
COMMENT ON COLUMN public.fleet_vehicles.insurance_expiry IS 'Policy expiry; surfaces on manager action list <30d.';
COMMENT ON COLUMN public.fleet_vehicles.sticker_expiry IS 'Road tax / inspection sticker expiry.';

-- ── Fuel authorization log (unique code only when mileage–visit integrity passes) ──
CREATE TABLE IF NOT EXISTS public.fleet_fuel_authorizations (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id               uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  vehicle_id               uuid NOT NULL REFERENCES public.fleet_vehicles (id) ON DELETE CASCADE,
  window_start             timestamptz NOT NULL,
  window_end               timestamptz NOT NULL DEFAULT now(),
  recorded_odometer_km     numeric(12, 2) NOT NULL,
  previous_odometer_km     numeric(12, 2),
  recorded_delta_km        numeric(12, 2) NOT NULL,
  submitted_visit_count    int NOT NULL DEFAULT 0,
  visits_pharmacy          int NOT NULL DEFAULT 0,
  visits_doctor            int NOT NULL DEFAULT 0,
  mileage_visit_match      boolean NOT NULL DEFAULT false,
  fuel_auth_code           text UNIQUE,
  rejection_reason         text,
  created_at               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fleet_fuel_auth_profile ON public.fleet_fuel_authorizations (profile_id, created_at DESC);

COMMENT ON COLUMN public.fleet_fuel_authorizations.mileage_visit_match IS
  'True when trip delta aligns with submitted smart-visit count (see fleet_request_fuel_authorization).';
COMMENT ON COLUMN public.fleet_fuel_authorizations.fuel_auth_code IS
  'Unique station auth code; only set when mileage_visit_match is true.';

-- ── HR contract templates & per-rep assignments (signature + PDF) ─────────────
CREATE TABLE IF NOT EXISTS public.hr_contract_templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code  text NOT NULL DEFAULT 'SS' CHECK (country_code IN ('SS', 'KE')),
  title         text NOT NULL,
  body_text     text NOT NULL,
  version_label text NOT NULL DEFAULT 'v1',
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.hr_contract_assignments (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id               uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  template_id              uuid NOT NULL REFERENCES public.hr_contract_templates (id) ON DELETE RESTRICT,
  expires_at               date NOT NULL,
  signed_at                timestamptz,
  signature_png_base64     text,
  signed_pdf_storage_path  text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (profile_id, template_id)
);

CREATE INDEX IF NOT EXISTS idx_hr_contract_assign_profile ON public.hr_contract_assignments (profile_id);
CREATE INDEX IF NOT EXISTS idx_hr_contract_assign_expires ON public.hr_contract_assignments (expires_at)
  WHERE signed_at IS NULL;

COMMENT ON COLUMN public.hr_contract_assignments.signature_png_base64 IS
  'PNG image bytes as base64 (no data: prefix) or full data URL from SignaturePad.';
COMMENT ON COLUMN public.hr_contract_assignments.expires_at IS
  'Assignment / document expiry; unsigned expiring soon hits manager action list.';

-- ── One in-app digest notification per manager per local UTC date ─────────────
CREATE TABLE IF NOT EXISTS public.governance_manager_digest_log (
  manager_profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  digest_date        date NOT NULL,
  item_count         int NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (manager_profile_id, digest_date)
);

-- ── RPC: fuel code (mileage must align with visit-derived corridor) ────────
CREATE OR REPLACE FUNCTION public.fleet_request_fuel_authorization(
  p_vehicle_id uuid,
  p_odometer_km numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role public.app_role;
  v_vehicle record;
  v_window_start timestamptz;
  v_prev numeric;
  v_delta numeric;
  v_ph int;
  v_doc int;
  v_vis int;
  v_target numeric;
  v_tol numeric;
  v_match boolean;
  v_code text;
  v_reason text;
  v_cc text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Not authenticated');
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('sales_representative', 'marketing_representative', 'admin', 'ceo') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Only field reps may request fuel codes');
  END IF;

  SELECT * INTO v_vehicle FROM public.fleet_vehicles WHERE id = p_vehicle_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Vehicle not found');
  END IF;

  IF v_vehicle.assigned_profile_id IS DISTINCT FROM v_uid AND v_role IS DISTINCT FROM 'admin' AND v_role IS DISTINCT FROM 'ceo' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Vehicle is not assigned to you');
  END IF;

  IF p_odometer_km IS NULL OR p_odometer_km <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Enter a valid odometer reading');
  END IF;

  SELECT max(created_at) INTO v_window_start
  FROM public.fleet_fuel_authorizations
  WHERE profile_id = v_uid AND vehicle_id = p_vehicle_id AND fuel_auth_code IS NOT NULL;

  v_window_start := coalesce(v_window_start, now() - interval '14 days');

  SELECT recorded_odometer_km INTO v_prev
  FROM public.fleet_fuel_authorizations
  WHERE profile_id = v_uid AND vehicle_id = p_vehicle_id AND fuel_auth_code IS NOT NULL
  ORDER BY created_at DESC LIMIT 1;

  v_prev := coalesce(v_prev, v_vehicle.last_odometer_km);
  IF v_prev IS NULL THEN
    v_delta := 0;
  ELSE
    v_delta := p_odometer_km - v_prev;
  END IF;

  IF v_prev IS NOT NULL AND v_delta < 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Odometer is less than previous reading');
  END IF;

  SELECT count(*)::int INTO v_ph
  FROM public.crm_pharmacy_smart_visits
  WHERE profile_id = v_uid AND submitted_at >= v_window_start AND submitted_at <= now();

  SELECT count(*)::int INTO v_doc
  FROM public.crm_doctor_smart_visits
  WHERE profile_id = v_uid AND submitted_at >= v_window_start AND submitted_at <= now();

  v_vis := v_ph + v_doc;

  -- Target ~25 km per submitted visit; tolerance scales with activity (zero-cost governance band).
  v_target := v_vis * 25;
  v_tol := greatest(20::numeric, v_vis * 8::numeric);
  v_match := v_vis > 0 AND v_prev IS NOT NULL AND abs(v_delta - v_target) <= v_tol;

  IF v_vis = 0 THEN
    v_match := false;
    v_reason := 'No pharmacy or doctor smart visits in the current window — log field visits before fuel.';
  ELSIF v_prev IS NULL THEN
    v_match := false;
    v_reason := 'Set a baseline odometer on the vehicle (admin) or submit a first reading without code; subsequent requests require mileage alignment.';
  ELSIF NOT v_match THEN
    v_reason := format(
      'Trip km (%s) vs visits (%s) outside integrity band (target ~%s km ±%s).',
      trim(to_char(v_delta, '999999999999D99')),
      v_vis::text,
      trim(to_char(v_target, '999999999999D99')),
      trim(to_char(v_tol, '999999999999D99'))
    );
  END IF;

  v_cc := v_vehicle.country_code;
  v_code := upper(v_cc || '-' || encode(gen_random_bytes(10), 'hex'));

  INSERT INTO public.fleet_fuel_authorizations (
    profile_id, vehicle_id, window_start, window_end,
    recorded_odometer_km, previous_odometer_km, recorded_delta_km,
    submitted_visit_count, visits_pharmacy, visits_doctor,
    mileage_visit_match, fuel_auth_code, rejection_reason
  ) VALUES (
    v_uid, p_vehicle_id, v_window_start, now(),
    p_odometer_km, v_prev, coalesce(v_delta, 0),
    v_vis, v_ph, v_doc,
    v_match, CASE WHEN v_match THEN v_code ELSE NULL END,
    CASE WHEN v_match THEN NULL ELSE v_reason END
  );

  IF v_match THEN
    UPDATE public.fleet_vehicles
    SET last_odometer_km = p_odometer_km, updated_at = now()
    WHERE id = p_vehicle_id;
    RETURN jsonb_build_object(
      'ok', true,
      'fuel_auth_code', v_code,
      'visit_count', v_vis,
      'delta_km', v_delta
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', false,
    'reason', coalesce(v_reason, 'Mileage does not match submitted visit cadence'),
    'visit_count', v_vis,
    'delta_km', v_delta
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fleet_request_fuel_authorization(uuid, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fleet_request_fuel_authorization(uuid, numeric) TO authenticated, service_role;

COMMENT ON FUNCTION public.fleet_request_fuel_authorization IS
  'Issues a unique fuel_auth_code only when recorded trip km aligns with smart-visit count in the window (25 km/visit ± tolerance).';

-- ── RPC: daily digest → in-app notification (optional cron: call at 07:00 UTC) ─
CREATE OR REPLACE FUNCTION public.governance_send_daily_digest_if_eligible()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mgr uuid := auth.uid();
  v_role public.app_role;
  v_day date := (timezone('utc', now()))::date;
  v_cnt int := 0;
  v_msg text;
  rep_ids uuid[];
BEGIN
  IF v_mgr IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Not authenticated');
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = v_mgr;
  IF v_role NOT IN ('wholesale_manager', 'operations_manager', 'admin', 'ceo') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Managers only');
  END IF;

  IF EXISTS (SELECT 1 FROM public.governance_manager_digest_log WHERE manager_profile_id = v_mgr AND digest_date = v_day) THEN
    RETURN jsonb_build_object('ok', true, 'skipped', true);
  END IF;

  SELECT coalesce(array_agg(p.id), ARRAY[]::uuid[])
  INTO rep_ids
  FROM public.profiles p
  WHERE p.status = 'active'
    AND p.app_role IN ('sales_representative', 'marketing_representative')
    AND (
      v_role IN ('admin', 'ceo')
      OR p.field_manager_profile_id = v_mgr
    );

  IF rep_ids IS NULL OR cardinality(rep_ids) = 0 THEN
    INSERT INTO public.governance_manager_digest_log (manager_profile_id, digest_date, item_count)
    VALUES (v_mgr, v_day, 0)
    ON CONFLICT (manager_profile_id, digest_date) DO NOTHING;
    RETURN jsonb_build_object('ok', true, 'items', 0);
  END IF;

  SELECT
    (SELECT count(*)::int FROM public.fleet_vehicles fv
      WHERE fv.assigned_profile_id = ANY (rep_ids)
        AND (
          (fv.insurance_expiry IS NOT NULL AND fv.insurance_expiry <= v_day + 30 AND fv.insurance_expiry >= v_day - 1)
          OR (fv.sticker_expiry IS NOT NULL AND fv.sticker_expiry <= v_day + 30 AND fv.sticker_expiry >= v_day - 1)
        ))
    + (SELECT count(*)::int FROM public.hr_contract_assignments a
        WHERE a.profile_id = ANY (rep_ids)
          AND a.expires_at <= v_day + 30
          AND a.expires_at >= v_day - 1)
  INTO v_cnt;

  INSERT INTO public.governance_manager_digest_log (manager_profile_id, digest_date, item_count)
  VALUES (v_mgr, v_day, coalesce(v_cnt, 0))
  ON CONFLICT (manager_profile_id, digest_date) DO UPDATE SET item_count = EXCLUDED.item_count;

  IF coalesce(v_cnt, 0) > 0 THEN
    v_msg := format(
      'Governance: %s fleet/contract item(s) need attention in the next 30 days. Open the manager follow-up queue.',
      v_cnt
    );
    PERFORM private.notify_user(
      v_mgr,
      '[Governance] Upcoming expiries',
      v_msg,
      'warning',
      '/crm/manager/follow-up-queue'
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'items', coalesce(v_cnt, 0));
END;
$$;

REVOKE ALL ON FUNCTION public.governance_send_daily_digest_if_eligible() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.governance_send_daily_digest_if_eligible() TO authenticated, service_role;

COMMENT ON FUNCTION public.governance_send_daily_digest_if_eligible IS
  'Once per UTC day per manager: if team has fleet insurance/sticker or unsigned contracts expiring ≤30d, enqueue in-app notification. Supabase cron can call via service role.';

-- ── RLS ─────────────────────────────────────────────────────────────────────
ALTER TABLE public.fleet_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fleet_fuel_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_contract_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_contract_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.governance_manager_digest_log ENABLE ROW LEVEL SECURITY;

-- Fleet vehicles: reps see assigned; managers see team assigned; finance exec sees all
CREATE POLICY fleet_vehicles_select_rep ON public.fleet_vehicles
  FOR SELECT TO authenticated
  USING (
    assigned_profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo', 'hr_admin'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = fleet_vehicles.assigned_profile_id
    )
  );

CREATE POLICY fleet_vehicles_mutate_admin ON public.fleet_vehicles
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo')));

CREATE POLICY fleet_fuel_auth_select_own_or_team ON public.fleet_fuel_authorizations
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = fleet_fuel_authorizations.profile_id
    )
  );

-- Fuel rows are inserted only via SECURITY DEFINER RPC (table owner bypasses RLS).

CREATE POLICY hr_contract_templates_select ON public.hr_contract_templates
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY hr_contract_templates_write ON public.hr_contract_templates
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo', 'hr_admin')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo', 'hr_admin')));

CREATE POLICY hr_contract_assign_select ON public.hr_contract_assignments
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo', 'hr_admin'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = hr_contract_assignments.profile_id
    )
  );

CREATE POLICY hr_contract_assign_update_own ON public.hr_contract_assignments
  FOR UPDATE TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY hr_contract_assign_insert_hr ON public.hr_contract_assignments
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo', 'hr_admin'))
  );

CREATE POLICY governance_digest_select_own ON public.governance_manager_digest_log
  FOR SELECT TO authenticated
  USING (manager_profile_id = auth.uid());

-- Digest rows inserted by SECURITY DEFINER RPC (bypasses RLS for owner role).
-- Optional: extend with a batch SECURITY DEFINER job + pg_cron if you want server-side
-- digests without a manager opening the app. The UI calls governance_send_daily_digest_if_eligible()
-- when a manager loads the CRM follow-up queue (uses auth.uid()).