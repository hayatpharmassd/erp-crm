-- HIFE: clinic GPS verify RPC, crm_commitments HIFE columns, SR push hook (pg_net optional), UGC seeding tracker.

-- ---------------------------------------------------------------------------
-- 1. profiles — device push token for Edge push to SR
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS expo_push_token text;

COMMENT ON COLUMN public.profiles.expo_push_token IS 'Expo Push token for HIFE fulfillment notifications (SR).';

-- ---------------------------------------------------------------------------
-- 2. Haversine + verify clinic GPS (MR on-site)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.haversine_meters(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
  RETURNS numeric
  LANGUAGE sql
  IMMUTABLE
  STRICT
AS $$
  SELECT round(
    (6371000.0 * acos(
      least(1::double precision,
        greatest(-1::double precision,
          cos(radians(lat1)) * cos(radians(lat2))
          * cos(radians(lon2) - radians(lon1))
          + sin(radians(lat1)) * sin(radians(lat2))
        )
      )
    ))::numeric,
    2
  );
$$;

REVOKE ALL ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.haversine_meters(double precision, double precision, double precision, double precision) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_clinic_gps(
  p_clinic_id uuid,
  p_lat       double precision,
  p_lng       double precision,
  p_allow_executive_bypass boolean DEFAULT true
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_role  app_role;
  v_clinic public.customers%ROWTYPE;
  v_dist  numeric;
  v_radius numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF NOT private.can_access_hife_crm() THEN
    RAISE EXCEPTION 'CRM access denied';
  END IF;

  SELECT * INTO v_clinic FROM public.customers c
   WHERE c.id = p_clinic_id
     AND c.deleted_at IS NULL
     AND c.customer_type = 'clinic';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Clinic not found';
  END IF;

  IF v_clinic.latitude IS NULL OR v_clinic.longitude IS NULL THEN
    RAISE EXCEPTION 'Clinic has no registered GPS coordinates';
  END IF;

  v_radius := COALESCE(v_clinic.gps_radius_meters, 200)::numeric;

  IF p_allow_executive_bypass AND v_role IN ('admin', 'ceo') THEN
    UPDATE public.customers SET
      gps_verified_at = now(),
      gps_verified_by = v_uid,
      updated_at = now()
    WHERE id = p_clinic_id;
    RETURN jsonb_build_object('ok', true, 'bypass', true, 'distance_m', null);
  END IF;

  v_dist := public.haversine_meters(
    v_clinic.latitude::double precision,
    v_clinic.longitude::double precision,
    p_lat,
    p_lng
  );

  IF v_dist > v_radius THEN
    RAISE EXCEPTION 'Outside unlock radius: %.0f m > %s m', v_dist, v_radius;
  END IF;

  UPDATE public.customers SET
    gps_verified_at = now(),
    gps_verified_by = v_uid,
    updated_at = now()
  WHERE id = p_clinic_id;

  RETURN jsonb_build_object('ok', true, 'bypass', false, 'distance_m', v_dist);
END;
$$;

REVOKE ALL ON FUNCTION public.verify_clinic_gps(uuid, double precision, double precision, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_clinic_gps(uuid, double precision, double precision, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. crm_commitments — HIFE MR→SR columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_commitments
  ADD COLUMN IF NOT EXISTS clinic_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pharmacy_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fulfillment_notified_at timestamptz;

COMMENT ON COLUMN public.crm_commitments.employee_id IS 'MR employee (committer) — employees.id.';
COMMENT ON COLUMN public.crm_commitments.clinic_customer_id IS 'Clinic where MR logged the commitment.';
COMMENT ON COLUMN public.crm_commitments.pharmacy_customer_id IS 'Pharmacy to fulfill (SR zone).';

DROP POLICY IF EXISTS "crm_commitments_mutate_hife" ON public.crm_commitments;
CREATE POLICY "crm_commitments_mutate_hife" ON public.crm_commitments
  FOR INSERT TO authenticated
  WITH CHECK (private.can_access_hife_crm());

DROP POLICY IF EXISTS "crm_commitments_select_hife" ON public.crm_commitments;
CREATE POLICY "crm_commitments_select_hife" ON public.crm_commitments
  FOR SELECT TO authenticated
  USING (private.can_access_hife_crm());

DROP POLICY IF EXISTS "crm_commitments_update_hife" ON public.crm_commitments;
CREATE POLICY "crm_commitments_update_hife" ON public.crm_commitments
  FOR UPDATE TO authenticated
  USING (private.can_access_hife_crm())
  WITH CHECK (private.can_access_hife_crm());

-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_influencers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text NOT NULL,
  handle       text,
  platform     text,
  contact_notes text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.crm_pharmacy_ugc_tracking (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  influencer_id        uuid NOT NULL REFERENCES public.crm_influencers(id) ON DELETE CASCADE,
  pharmacy_customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  campaign_label       text,
  product_notes        text,
  status               text NOT NULL DEFAULT 'sample_delivered'
    CHECK (status IN ('sample_delivered', 'post_live', 'ugc_collected')),
  scheduled_post_date  date,
  post_url             text,
  ugc_asset_url        text,
  notes                text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_pharmacy_ugc_influencer_pharmacy_idx
  ON public.crm_pharmacy_ugc_tracking (influencer_id, pharmacy_customer_id);

CREATE OR REPLACE FUNCTION public.touch_crm_ugc_row()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS trg_crm_inf_updated ON public.crm_influencers;
CREATE TRIGGER trg_crm_inf_updated
  BEFORE UPDATE ON public.crm_influencers
  FOR EACH ROW EXECUTE FUNCTION public.touch_crm_ugc_row();

DROP TRIGGER IF EXISTS trg_crm_ugc_updated ON public.crm_pharmacy_ugc_tracking;
CREATE TRIGGER trg_crm_ugc_updated
  BEFORE UPDATE ON public.crm_pharmacy_ugc_tracking
  FOR EACH ROW EXECUTE FUNCTION public.touch_crm_ugc_row();

ALTER TABLE public.crm_influencers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_pharmacy_ugc_tracking ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crm_influencers_hife" ON public.crm_influencers;
CREATE POLICY "crm_influencers_hife" ON public.crm_influencers
  FOR ALL TO authenticated
  USING (private.can_access_hife_crm())
  WITH CHECK (private.can_access_hife_crm());

DROP POLICY IF EXISTS "crm_ugc_tracking_hife" ON public.crm_pharmacy_ugc_tracking;
CREATE POLICY "crm_ugc_tracking_hife" ON public.crm_pharmacy_ugc_tracking
  FOR ALL TO authenticated
  USING (private.can_access_hife_crm())
  WITH CHECK (private.can_access_hife_crm());
