-- Doctor CRM registry: flexible nullable HCP profiles, reference lists, A/B/C classification.

-- ---------------------------------------------------------------------------
-- Reference lists (Medical Specialties, Major Tribes, Major Counties, Workplace Types)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_reference_list_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_key    text NOT NULL CHECK (list_key IN (
                'medical_specialty',
                'major_tribe',
                'major_county',
                'workplace_type'
              )),
  label       text NOT NULL,
  sort_order  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (list_key, label)
);

CREATE INDEX IF NOT EXISTS idx_crm_reference_list_items_key
  ON public.crm_reference_list_items (list_key, sort_order)
  WHERE is_active;

COMMENT ON TABLE public.crm_reference_list_items IS
  'Dropdown values for Doctor CRM (seeded from Reference Lists CSV).';

-- ---------------------------------------------------------------------------
-- Classification thresholds (X = min volume for A, Y = min potential score for A)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_doctor_classification_settings (
  id                         int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tier_a_min_patient_volume  numeric NOT NULL DEFAULT 100,
  tier_a_min_potential_score numeric NOT NULL DEFAULT 7,
  tier_b_min_patient_volume  numeric NOT NULL DEFAULT 50,
  tier_b_min_potential_score numeric NOT NULL DEFAULT 5,
  updated_at                 timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.crm_doctor_classification_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

COMMENT ON TABLE public.crm_doctor_classification_settings IS
  'Singleton: auto-classification thresholds (A = volume > X AND potential > Y).';

-- ---------------------------------------------------------------------------
-- Doctor CRM registry (all demographic / professional / workplace / metric fields nullable)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_doctors (
  id                              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Demographics
  salutation                      text,
  first_name                      text,
  middle_name                     text,
  last_name                       text,
  preferred_name                  text,
  gender                          text,
  date_of_birth                   date,
  national_id                     text,
  phone_primary                   text,
  phone_secondary                 text,
  email                           text,
  whatsapp                        text,
  tribe                           text,
  county                          text,
  sub_county                      text,
  city_town                       text,
  physical_address                text,
  photo_url                       text,
  -- Professional
  medical_specialty               text,
  sub_specialty                   text,
  qualification                   text,
  license_number                  text,
  medical_council_registration    text,
  years_in_practice               numeric,
  languages_spoken                text,
  professional_notes              text,
  -- Workplace
  workplace_name                  text,
  workplace_type                  text,
  workplace_address               text,
  workplace_phone                 text,
  department                      text,
  facility_id                     uuid REFERENCES public.crm_health_facilities(id) ON DELETE SET NULL,
  clinic_customer_id              uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  facility_doctor_id              uuid REFERENCES public.crm_facility_doctors(id) ON DELETE SET NULL,
  -- Metrics (Med Rep visit capture)
  monthly_patient_volume          numeric,
  potential_score                 numeric,
  satisfaction_score              numeric,
  last_contact_date               date,
  next_follow_up_date             date,
  visit_notes                     text,
  -- Classification
  auto_classification             public.crm_territory_segment NOT NULL DEFAULT 'C',
  manual_classification_override  public.crm_territory_segment,
  assigned_rep_profile_id         uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_profile_id           uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at                      timestamptz NOT NULL DEFAULT now(),
  updated_at                      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_doctors_assigned_rep
  ON public.crm_doctors (assigned_rep_profile_id);

CREATE INDEX IF NOT EXISTS idx_crm_doctors_auto_class
  ON public.crm_doctors (auto_classification);

CREATE INDEX IF NOT EXISTS idx_crm_doctors_last_contact
  ON public.crm_doctors (last_contact_date DESC NULLS LAST);

COMMENT ON TABLE public.crm_doctors IS
  'Doctor CRM registry — all profile fields optional; Med Rep editable.';

COMMENT ON COLUMN public.crm_doctors.manual_classification_override IS
  'Manager override; when set, supersedes auto_classification in the UI.';

-- ---------------------------------------------------------------------------
-- Classification engine
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.crm_compute_doctor_auto_classification(
  p_volume numeric,
  p_score  numeric
)
RETURNS public.crm_territory_segment
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s public.crm_doctor_classification_settings%ROWTYPE;
  v_vol numeric := COALESCE(p_volume, 0);
  v_scr numeric := COALESCE(p_score, 0);
BEGIN
  SELECT * INTO s FROM public.crm_doctor_classification_settings WHERE id = 1;
  IF NOT FOUND THEN
    RETURN 'C'::public.crm_territory_segment;
  END IF;

  IF p_volume IS NULL AND p_score IS NULL THEN
    RETURN 'C'::public.crm_territory_segment;
  END IF;

  IF v_vol > s.tier_a_min_patient_volume AND v_scr > s.tier_a_min_potential_score THEN
    RETURN 'A'::public.crm_territory_segment;
  END IF;

  IF v_vol > s.tier_b_min_patient_volume OR v_scr > s.tier_b_min_potential_score THEN
    RETURN 'B'::public.crm_territory_segment;
  END IF;

  RETURN 'C'::public.crm_territory_segment;
END;
$$;

COMMENT ON FUNCTION public.crm_compute_doctor_auto_classification(numeric, numeric) IS
  'Tier A when monthly patient volume > X AND potential score > Y (from settings singleton).';

CREATE OR REPLACE FUNCTION public.crm_doctors_apply_auto_classification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.auto_classification := public.crm_compute_doctor_auto_classification(
    NEW.monthly_patient_volume,
    NEW.potential_score
  );
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_doctors_auto_classification ON public.crm_doctors;
CREATE TRIGGER trg_crm_doctors_auto_classification
  BEFORE INSERT OR UPDATE OF monthly_patient_volume, potential_score ON public.crm_doctors
  FOR EACH ROW
  EXECUTE FUNCTION public.crm_doctors_apply_auto_classification();

CREATE OR REPLACE FUNCTION public.crm_doctors_guard_classification_override()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.manual_classification_override IS DISTINCT FROM OLD.manual_classification_override
     AND NOT public.crm_can_manage_doctor_classification() THEN
    NEW.manual_classification_override := OLD.manual_classification_override;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_doctors_guard_override ON public.crm_doctors;
CREATE TRIGGER trg_crm_doctors_guard_override
  BEFORE UPDATE ON public.crm_doctors
  FOR EACH ROW
  EXECUTE FUNCTION public.crm_doctors_guard_classification_override();

DROP TRIGGER IF EXISTS trg_crm_doctors_updated ON public.crm_doctors;
CREATE TRIGGER trg_crm_doctors_updated
  BEFORE UPDATE ON public.crm_doctors
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE VIEW public.v_crm_doctors_effective
WITH (security_invoker = true) AS
SELECT
  d.*,
  COALESCE(d.manual_classification_override, d.auto_classification) AS effective_classification
FROM public.crm_doctors d;

COMMENT ON VIEW public.v_crm_doctors_effective IS
  'Doctor CRM rows with effective A/B/C (manual override wins).';

-- ---------------------------------------------------------------------------
-- Seed reference lists (replace via Reference Lists CSV import in admin later)
-- ---------------------------------------------------------------------------
INSERT INTO public.crm_reference_list_items (list_key, label, sort_order) VALUES
  ('medical_specialty', 'General Practice', 10),
  ('medical_specialty', 'Internal Medicine', 20),
  ('medical_specialty', 'Paediatrics', 30),
  ('medical_specialty', 'Obstetrics & Gynaecology', 40),
  ('medical_specialty', 'Surgery', 50),
  ('medical_specialty', 'Orthopaedics', 60),
  ('medical_specialty', 'Cardiology', 70),
  ('medical_specialty', 'Dermatology', 80),
  ('medical_specialty', 'Psychiatry', 90),
  ('medical_specialty', 'ENT', 100),
  ('medical_specialty', 'Ophthalmology', 110),
  ('medical_specialty', 'Urology', 120),
  ('medical_specialty', 'Neurology', 130),
  ('medical_specialty', 'Radiology', 140),
  ('medical_specialty', 'Anaesthesia', 150),
  ('medical_specialty', 'Emergency Medicine', 160),
  ('medical_specialty', 'Family Medicine', 170),
  ('medical_specialty', 'Other', 999),
  ('major_tribe', 'Dinka', 10),
  ('major_tribe', 'Nuer', 20),
  ('major_tribe', 'Bari', 30),
  ('major_tribe', 'Shilluk', 40),
  ('major_tribe', 'Zande', 50),
  ('major_tribe', 'Murle', 60),
  ('major_tribe', 'Lotuko', 70),
  ('major_tribe', 'Toposa', 80),
  ('major_tribe', 'Other', 999),
  ('major_county', 'Central Equatoria', 10),
  ('major_county', 'Eastern Equatoria', 20),
  ('major_county', 'Western Equatoria', 30),
  ('major_county', 'Jonglei', 40),
  ('major_county', 'Unity', 50),
  ('major_county', 'Upper Nile', 60),
  ('major_county', 'Lakes', 70),
  ('major_county', 'Warrap', 80),
  ('major_county', 'Northern Bahr el Ghazal', 90),
  ('major_county', 'Western Bahr el Ghazal', 100),
  ('major_county', 'Other', 999),
  ('workplace_type', 'Public Hospital', 10),
  ('workplace_type', 'Private Hospital', 20),
  ('workplace_type', 'Health Centre', 30),
  ('workplace_type', 'Clinic', 40),
  ('workplace_type', 'Polyclinic', 50),
  ('workplace_type', 'Teaching Hospital', 60),
  ('workplace_type', 'Military Hospital', 70),
  ('workplace_type', 'NGO Facility', 80),
  ('workplace_type', 'Private Practice', 90),
  ('workplace_type', 'Other', 999)
ON CONFLICT (list_key, label) DO NOTHING;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_reference_list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_doctor_classification_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_doctors ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.crm_can_manage_doctor_classification()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'operations_manager'
  );
$$;

DROP POLICY IF EXISTS crm_reference_list_items_select ON public.crm_reference_list_items;
CREATE POLICY crm_reference_list_items_select ON public.crm_reference_list_items
  FOR SELECT TO authenticated
  USING (private.can_access_hife_crm());

DROP POLICY IF EXISTS crm_reference_list_items_admin ON public.crm_reference_list_items;
CREATE POLICY crm_reference_list_items_admin ON public.crm_reference_list_items
  FOR ALL TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_doctor_classification_settings_select ON public.crm_doctor_classification_settings;
CREATE POLICY crm_doctor_classification_settings_select ON public.crm_doctor_classification_settings
  FOR SELECT TO authenticated
  USING (private.can_access_hife_crm());

DROP POLICY IF EXISTS crm_doctor_classification_settings_admin ON public.crm_doctor_classification_settings;
CREATE POLICY crm_doctor_classification_settings_admin ON public.crm_doctor_classification_settings
  FOR ALL TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.crm_can_manage_doctor_classification()
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND public.crm_can_manage_doctor_classification()
  );

DROP POLICY IF EXISTS crm_doctors_select ON public.crm_doctors;
CREATE POLICY crm_doctors_select ON public.crm_doctors
  FOR SELECT TO authenticated
  USING (private.can_access_hife_crm());

DROP POLICY IF EXISTS crm_doctors_insert ON public.crm_doctors;
CREATE POLICY crm_doctors_insert ON public.crm_doctors
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_access_hife_crm()
    AND (
      public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
      OR assigned_rep_profile_id IS NULL
      OR assigned_rep_profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS crm_doctors_update ON public.crm_doctors;
CREATE POLICY crm_doctors_update ON public.crm_doctors
  FOR UPDATE TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
      OR assigned_rep_profile_id IS NULL
      OR assigned_rep_profile_id = auth.uid()
    )
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND (
      public.get_app_role() IN ('admin', 'ceo', 'wholesale_manager', 'operations_manager')
      OR assigned_rep_profile_id IS NULL
      OR assigned_rep_profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS crm_doctors_delete_admin ON public.crm_doctors;
CREATE POLICY crm_doctors_delete_admin ON public.crm_doctors
  FOR DELETE TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

GRANT SELECT ON public.v_crm_doctors_effective TO authenticated;
