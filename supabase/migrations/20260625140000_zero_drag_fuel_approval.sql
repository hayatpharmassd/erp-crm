-- Zero-Drag: weekly fuel requests land as pending; Sales Manager approves (active rep, not salary-fuel).
-- Runs after Rome edition RPC.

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
    v_uid, p_week_start, v_amount, v_track, v_vis, 'pending'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'pending', true,
    'amount_usd', v_amount,
    'rep_track', v_track,
    'visit_count', v_vis
  );
END;
$$;

REVOKE ALL ON FUNCTION public.request_weekly_performance_fuel_advance(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_weekly_performance_fuel_advance(date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.approve_performance_fuel_advance(p_advance_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mgr uuid := auth.uid();
  v_role public.app_role;
  v_rep uuid;
  v_status text;
  v_vis_now int;
  v_fuel_inc boolean;
  v_excl boolean;
BEGIN
  IF v_mgr IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Not authenticated');
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = v_mgr;

  IF v_role NOT IN ('wholesale_manager', 'operations_manager', 'admin', 'ceo') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Only managers or admins can approve fuel advances.');
  END IF;

  SELECT fa.profile_id, fa.status
  INTO v_rep, v_status
  FROM public.fuel_advances fa
  WHERE fa.id = p_advance_id;

  IF v_rep IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Advance not found.');
  END IF;

  IF v_status IS DISTINCT FROM 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Only pending advances can be approved.');
  END IF;

  IF v_role IN ('wholesale_manager', 'operations_manager') THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles rep
      WHERE rep.id = v_rep
        AND rep.field_manager_profile_id = v_mgr
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'Rep is not on your roster.');
    END IF;
  END IF;

  SELECT
    COALESCE(fuel_included_in_salary, false),
    COALESCE(exclude_from_fuel_payout, false)
  INTO v_fuel_inc, v_excl
  FROM public.profiles
  WHERE id = v_rep;

  IF v_fuel_inc OR v_excl THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Rep is on salary-fuel or excluded from payout — reject instead.');
  END IF;

  SELECT
    (SELECT count(*)::int FROM public.crm_pharmacy_smart_visits v
      WHERE v.profile_id = v_rep AND v.submitted_at >= now() - interval '7 days')
    + (SELECT count(*)::int FROM public.crm_doctor_smart_visits d
      WHERE d.profile_id = v_rep AND d.submitted_at >= now() - interval '7 days')
  INTO v_vis_now;

  IF COALESCE(v_vis_now, 0) < 1 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Rep no longer meets the 7-day activity minimum.', 'visit_count', COALESCE(v_vis_now, 0));
  END IF;

  UPDATE public.fuel_advances
  SET status = 'approved', rejection_reason = NULL
  WHERE id = p_advance_id AND profile_id = v_rep AND status = 'pending';

  RETURN jsonb_build_object('ok', true, 'visit_count', v_vis_now);
END;
$$;

REVOKE ALL ON FUNCTION public.approve_performance_fuel_advance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_performance_fuel_advance(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reject_performance_fuel_advance(p_advance_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mgr uuid := auth.uid();
  v_role public.app_role;
  v_rep uuid;
  v_status text;
BEGIN
  IF v_mgr IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Not authenticated');
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = v_mgr;

  IF v_role NOT IN ('wholesale_manager', 'operations_manager', 'admin', 'ceo') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Only managers or admins can reject.');
  END IF;

  SELECT fa.profile_id, fa.status INTO v_rep, v_status
  FROM public.fuel_advances fa
  WHERE fa.id = p_advance_id;

  IF v_rep IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Advance not found.');
  END IF;

  IF v_status IS DISTINCT FROM 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'Only pending advances can be rejected.');
  END IF;

  IF v_role IN ('wholesale_manager', 'operations_manager') THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles rep
      WHERE rep.id = v_rep AND rep.field_manager_profile_id = v_mgr
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'Rep is not on your roster.');
    END IF;
  END IF;

  UPDATE public.fuel_advances
  SET status = 'rejected', rejection_reason = NULLIF(trim(p_reason), '')
  WHERE id = p_advance_id AND profile_id = v_rep AND status = 'pending';

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.reject_performance_fuel_advance(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_performance_fuel_advance(uuid, text) TO authenticated, service_role;

DROP POLICY IF EXISTS fuel_advances_update_manager ON public.fuel_advances;

CREATE POLICY fuel_advances_update_manager ON public.fuel_advances
  FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = fuel_advances.profile_id
    )
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.app_role IN ('admin', 'ceo'))
    OR EXISTS (
      SELECT 1 FROM public.profiles me
      JOIN public.profiles rep ON rep.field_manager_profile_id = me.id
      WHERE me.id = auth.uid()
        AND me.app_role IN ('wholesale_manager', 'operations_manager')
        AND rep.id = fuel_advances.profile_id
    )
  );
