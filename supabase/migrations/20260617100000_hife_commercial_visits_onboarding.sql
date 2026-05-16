-- HIFE CRM — Commercial excellence: 90-day onboarding fields, A/B/C territory,
-- health facilities, pharmacy-first doctor gating (8h window), smart visit payloads.
-- Spec: App_Visit_Specifications.txt, PM_Commercial_Excellence.txt

-- ---------------------------------------------------------------------------
-- 1. Territory segment (account & facility priority)
-- ---------------------------------------------------------------------------
CREATE TYPE public.crm_territory_segment AS ENUM ('A', 'B', 'C');

COMMENT ON TYPE public.crm_territory_segment IS
  'Commercial excellence A/B/C: A = high value / high volume, B = medium, C = strategic lower potential.';

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS territory_segment public.crm_territory_segment;

COMMENT ON COLUMN public.customers.territory_segment IS
  'Optional A/B/C for pharmacy or clinic row; used for visit cycles and UI priority.';

-- ---------------------------------------------------------------------------
-- 2. Employees — 90-day commercial onboarding anchor
-- ---------------------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS commercial_onboarding_start_date date,
  ADD COLUMN IF NOT EXISTS commercial_onboarding_completed_at timestamptz;

COMMENT ON COLUMN public.employees.commercial_onboarding_start_date IS
  'Day 1 of the 90-day commercial excellence program; phases 1–30 / 31–60 / 61–90 derived from calendar.';
COMMENT ON COLUMN public.employees.commercial_onboarding_completed_at IS
  'When the rep graduated the 90-day program (optional manual close).';

-- Phase: 1 = days 1–30, 2 = 31–60, 3 = 61–90, 4 = complete / beyond program
CREATE OR REPLACE FUNCTION public.commercial_onboarding_phase_for_employee(p_employee_id uuid)
RETURNS smallint
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
    WHEN e.commercial_onboarding_start_date IS NULL THEN NULL::smallint
    WHEN e.commercial_onboarding_completed_at IS NOT NULL THEN 4::smallint
    WHEN (CURRENT_DATE - e.commercial_onboarding_start_date) < 30 THEN 1::smallint
    WHEN (CURRENT_DATE - e.commercial_onboarding_start_date) < 60 THEN 2::smallint
    WHEN (CURRENT_DATE - e.commercial_onboarding_start_date) < 90 THEN 3::smallint
    ELSE 4::smallint
  END
  FROM public.employees e
  WHERE e.id = p_employee_id AND e.deleted_at IS NULL;
$$;

REVOKE ALL ON FUNCTION public.commercial_onboarding_phase_for_employee(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.commercial_onboarding_phase_for_employee(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Health facilities & rep assignment (territory-filtered in app)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_health_facilities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                text NOT NULL,
  territory_zone      text,
  territory_segment   public.crm_territory_segment NOT NULL DEFAULT 'C',
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_health_facilities_zone
  ON public.crm_health_facilities (territory_zone)
  WHERE territory_zone IS NOT NULL;

COMMENT ON TABLE public.crm_health_facilities IS
  'Compound site grouping pharmacies and doctors for pharmacy-first visit flows.';

CREATE OR REPLACE FUNCTION public.touch_crm_health_facility()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_health_facilities_updated ON public.crm_health_facilities;
CREATE TRIGGER trg_crm_health_facilities_updated
  BEFORE UPDATE ON public.crm_health_facilities
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_crm_health_facility();

-- Pharmacies attached to a facility (customer_type = pharmacy)
CREATE TABLE IF NOT EXISTS public.crm_facility_pharmacies (
  facility_id            uuid NOT NULL REFERENCES public.crm_health_facilities(id) ON DELETE CASCADE,
  pharmacy_customer_id   uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  sort_order             smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (facility_id, pharmacy_customer_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_facility_pharmacies_customer
  ON public.crm_facility_pharmacies (pharmacy_customer_id);

COMMENT ON TABLE public.crm_facility_pharmacies IS
  'Links customers (pharmacy) to a health facility for multi-pharmacy compounds.';

-- Doctors / HCPs at a facility (may optionally mirror a clinic customer)
CREATE TABLE IF NOT EXISTS public.crm_facility_doctors (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id           uuid NOT NULL REFERENCES public.crm_health_facilities(id) ON DELETE CASCADE,
  display_name          text NOT NULL,
  specialty             text,
  territory_segment     public.crm_territory_segment NOT NULL DEFAULT 'C',
  clinic_customer_id    uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_facility_doctors_facility
  ON public.crm_facility_doctors (facility_id);

COMMENT ON TABLE public.crm_facility_doctors IS
  'Prescribers at a facility; A/B/C priority and optional link to clinic customer row.';

DROP TRIGGER IF EXISTS trg_crm_facility_doctors_updated ON public.crm_facility_doctors;
CREATE TRIGGER trg_crm_facility_doctors_updated
  BEFORE UPDATE ON public.crm_facility_doctors
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_crm_health_facility();

-- Rep ↔ facility (profile = app user)
CREATE TABLE IF NOT EXISTS public.crm_rep_facility_access (
  profile_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  facility_id   uuid NOT NULL REFERENCES public.crm_health_facilities(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, facility_id)
);

CREATE INDEX IF NOT EXISTS idx_crm_rep_facility_access_facility
  ON public.crm_rep_facility_access (facility_id);

COMMENT ON TABLE public.crm_rep_facility_access IS
  'Field reps allowed to run smart visits at these facilities (territory scoping).';

-- ---------------------------------------------------------------------------
-- 4. Smart visits — pharmacy (6-screen payload) unlocks doctor for 8 hours
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_pharmacy_smart_visits (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id           uuid NOT NULL REFERENCES public.crm_health_facilities(id) ON DELETE RESTRICT,
  pharmacy_customer_id  uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  profile_id            uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitted_at          timestamptz NOT NULL DEFAULT now(),
  -- Screen 3 — stock audit (portfolio lines)
  stock_audit           jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Screen 4 — competitor
  competitor_check      jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Screen 5 — order & activation
  order_activation      jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Denormalized summary for dashboards
  summary_snapshot      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_pharmacy_smart_visits_stock_audit_array
    CHECK (jsonb_typeof(stock_audit) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_crm_pharmacy_smart_visits_facility_submitted
  ON public.crm_pharmacy_smart_visits (facility_id, submitted_at DESC);

COMMENT ON TABLE public.crm_pharmacy_smart_visits IS
  'Submitted pharmacy smart visit; marks an 8-hour gate for doctor visits at the same facility.';

CREATE OR REPLACE FUNCTION public.touch_crm_pharmacy_smart_visit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_pharmacy_smart_visits_updated ON public.crm_pharmacy_smart_visits;
CREATE TRIGGER trg_crm_pharmacy_smart_visits_updated
  BEFORE UPDATE ON public.crm_pharmacy_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_crm_pharmacy_smart_visit();

CREATE TABLE IF NOT EXISTS public.crm_doctor_smart_visits (
  id                        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id               uuid NOT NULL REFERENCES public.crm_health_facilities(id) ON DELETE RESTRICT,
  doctor_id                 uuid NOT NULL REFERENCES public.crm_facility_doctors(id) ON DELETE RESTRICT,
  pharmacy_smart_visit_id   uuid NOT NULL REFERENCES public.crm_pharmacy_smart_visits(id) ON DELETE RESTRICT,
  profile_id                uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submitted_at              timestamptz NOT NULL DEFAULT now(),
  products_detailed         jsonb NOT NULL DEFAULT '[]'::jsonb,
  key_message               jsonb NOT NULL DEFAULT '{}'::jsonb,
  objection_handling        jsonb NOT NULL DEFAULT '{}'::jsonb,
  commitment                jsonb NOT NULL DEFAULT '{}'::jsonb,
  feedback                  jsonb NOT NULL DEFAULT '{}'::jsonb,
  next_visit_plan           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at                timestamptz NOT NULL DEFAULT now(),
  updated_at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_doctor_smart_visits_products_array
    CHECK (jsonb_typeof(products_detailed) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_crm_doctor_smart_visits_facility_submitted
  ON public.crm_doctor_smart_visits (facility_id, submitted_at DESC);

COMMENT ON TABLE public.crm_doctor_smart_visits IS
  'Doctor smart visit; must reference a pharmacy visit at the same facility within 8 hours.';

DROP TRIGGER IF EXISTS trg_crm_doctor_smart_visits_updated ON public.crm_doctor_smart_visits;
CREATE TRIGGER trg_crm_doctor_smart_visits_updated
  BEFORE UPDATE ON public.crm_doctor_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_crm_pharmacy_smart_visit();

-- ---------------------------------------------------------------------------
-- 5. Pharmacy-first rule (exact 8-hour window at facility)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_pharmacy_first_doctor_visit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  pv_facility uuid;
  pv_submitted timestamptz;
BEGIN
  SELECT v.facility_id, v.submitted_at
    INTO pv_facility, pv_submitted
  FROM public.crm_pharmacy_smart_visits v
  WHERE v.id = NEW.pharmacy_smart_visit_id;

  IF pv_facility IS NULL THEN
    RAISE EXCEPTION 'Pharmacy-first: linked pharmacy visit not found.'
      USING ERRCODE = '23514';
  END IF;

  IF pv_facility IS DISTINCT FROM NEW.facility_id THEN
    RAISE EXCEPTION 'Pharmacy-first: facility mismatch between doctor visit and pharmacy visit.'
      USING ERRCODE = '23514';
  END IF;

  IF pv_submitted < now() - interval '8 hours' THEN
    RAISE EXCEPTION 'Pharmacy-first: complete a pharmacy audit at this facility within the last 8 hours before starting a doctor visit.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_doctor_visit_pharmacy_first ON public.crm_doctor_smart_visits;
CREATE TRIGGER trg_doctor_visit_pharmacy_first
  BEFORE INSERT OR UPDATE OF facility_id, pharmacy_smart_visit_id
  ON public.crm_doctor_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_pharmacy_first_doctor_visit();

-- App helper: latest qualifying pharmacy gate for UI
CREATE OR REPLACE FUNCTION public.pharmacy_gate_status_for_facility(p_facility_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_submitted timestamptz;
BEGIN
  SELECT v.id, v.submitted_at
    INTO v_id, v_submitted
  FROM public.crm_pharmacy_smart_visits v
  WHERE v.facility_id = p_facility_id
    AND v.submitted_at >= now() - interval '8 hours'
  ORDER BY v.submitted_at DESC
  LIMIT 1;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'blocked_reason',
      'Please complete the attached pharmacy visit before visiting the doctor.',
      'pharmacy_visit_id', NULL,
      'gate_expires_at', NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'blocked_reason', NULL,
    'pharmacy_visit_id', v_id,
    'gate_expires_at', (v_submitted + interval '8 hours')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pharmacy_gate_status_for_facility(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pharmacy_gate_status_for_facility(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5b. Integrity — assignment & nested FK semantics (app + DB aligned)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_smart_visit_facility_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.crm_rep_facility_access a
    WHERE a.facility_id = NEW.facility_id
      AND a.profile_id = NEW.profile_id
  ) THEN
    RETURN NEW;
  END IF;

  IF public.get_app_role() IN ('admin', 'ceo') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'You are not assigned to this facility for CRM visits.'
    USING ERRCODE = '23514';
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_pharmacy_customer_at_facility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.crm_facility_pharmacies fp
    WHERE fp.facility_id = NEW.facility_id
      AND fp.pharmacy_customer_id = NEW.pharmacy_customer_id
  ) THEN
    RETURN NEW;
  END IF;

  IF public.get_app_role() IN ('admin', 'ceo') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Selected pharmacy must be linked to this facility.'
    USING ERRCODE = '23514';
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_doctor_at_facility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.crm_facility_doctors d
    WHERE d.id = NEW.doctor_id
      AND d.facility_id = NEW.facility_id
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Selected doctor must belong to this facility.'
    USING ERRCODE = '23514';
END;
$$;

DROP TRIGGER IF EXISTS trg_pharmacy_smart_visit_assignment ON public.crm_pharmacy_smart_visits;
CREATE TRIGGER trg_pharmacy_smart_visit_assignment
  BEFORE INSERT OR UPDATE OF facility_id, profile_id
  ON public.crm_pharmacy_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_smart_visit_facility_assignment();

DROP TRIGGER IF EXISTS trg_pharmacy_smart_visit_customer_facility ON public.crm_pharmacy_smart_visits;
CREATE TRIGGER trg_pharmacy_smart_visit_customer_facility
  BEFORE INSERT OR UPDATE OF facility_id, pharmacy_customer_id
  ON public.crm_pharmacy_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_pharmacy_customer_at_facility();

DROP TRIGGER IF EXISTS trg_doctor_smart_visit_assignment ON public.crm_doctor_smart_visits;
CREATE TRIGGER trg_doctor_smart_visit_assignment
  BEFORE INSERT OR UPDATE OF facility_id, profile_id
  ON public.crm_doctor_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_smart_visit_facility_assignment();

DROP TRIGGER IF EXISTS trg_doctor_smart_visit_doctor_facility ON public.crm_doctor_smart_visits;
CREATE TRIGGER trg_doctor_smart_visit_doctor_facility
  BEFORE INSERT OR UPDATE OF facility_id, doctor_id
  ON public.crm_doctor_smart_visits
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_doctor_at_facility();

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_health_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_facility_pharmacies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_facility_doctors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_rep_facility_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_pharmacy_smart_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_doctor_smart_visits ENABLE ROW LEVEL SECURITY;

-- Facilities: reps see assigned; leadership sees all CRM
DROP POLICY IF EXISTS crm_health_facilities_select ON public.crm_health_facilities;
CREATE POLICY crm_health_facilities_select ON public.crm_health_facilities
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      public.get_app_role() IN ('admin', 'ceo', 'hr_admin', 'operations_manager')
      OR EXISTS (
        SELECT 1 FROM public.crm_rep_facility_access a
        WHERE a.facility_id = crm_health_facilities.id
          AND a.profile_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS crm_health_facilities_write_admin ON public.crm_health_facilities;
CREATE POLICY crm_health_facilities_write_admin ON public.crm_health_facilities
  FOR ALL TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

-- Child facility tables — same visibility as parent facility
DROP POLICY IF EXISTS crm_facility_pharmacies_select ON public.crm_facility_pharmacies;
CREATE POLICY crm_facility_pharmacies_select ON public.crm_facility_pharmacies
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND EXISTS (
      SELECT 1 FROM public.crm_health_facilities f
      WHERE f.id = crm_facility_pharmacies.facility_id
    )
    AND (
      public.get_app_role() IN ('admin', 'ceo', 'hr_admin', 'operations_manager')
      OR EXISTS (
        SELECT 1 FROM public.crm_rep_facility_access a
        WHERE a.facility_id = crm_facility_pharmacies.facility_id
          AND a.profile_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS crm_facility_pharmacies_write_admin ON public.crm_facility_pharmacies;
CREATE POLICY crm_facility_pharmacies_write_admin ON public.crm_facility_pharmacies
  FOR ALL TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_facility_doctors_select ON public.crm_facility_doctors;
CREATE POLICY crm_facility_doctors_select ON public.crm_facility_doctors
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      public.get_app_role() IN ('admin', 'ceo', 'hr_admin', 'operations_manager')
      OR EXISTS (
        SELECT 1 FROM public.crm_rep_facility_access a
        WHERE a.facility_id = crm_facility_doctors.facility_id
          AND a.profile_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS crm_facility_doctors_write_admin ON public.crm_facility_doctors;
CREATE POLICY crm_facility_doctors_write_admin ON public.crm_facility_doctors
  FOR ALL TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

-- Rep assignments: self read; admin manages
DROP POLICY IF EXISTS crm_rep_facility_access_select ON public.crm_rep_facility_access;
CREATE POLICY crm_rep_facility_access_select ON public.crm_rep_facility_access
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo', 'operations_manager')
    )
  );

DROP POLICY IF EXISTS crm_rep_facility_access_write_admin ON public.crm_rep_facility_access;
CREATE POLICY crm_rep_facility_access_write_admin ON public.crm_rep_facility_access
  FOR ALL TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_pharmacy_smart_visits_rw ON public.crm_pharmacy_smart_visits;
CREATE POLICY crm_pharmacy_smart_visits_select ON public.crm_pharmacy_smart_visits
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo', 'operations_manager', 'hr_admin')
    )
  );

CREATE POLICY crm_pharmacy_smart_visits_insert ON public.crm_pharmacy_smart_visits
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  );

CREATE POLICY crm_pharmacy_smart_visits_update ON public.crm_pharmacy_smart_visits
  FOR UPDATE TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  );

CREATE POLICY crm_pharmacy_smart_visits_delete ON public.crm_pharmacy_smart_visits
  FOR DELETE TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_doctor_smart_visits_rw ON public.crm_doctor_smart_visits;
CREATE POLICY crm_doctor_smart_visits_select ON public.crm_doctor_smart_visits
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo', 'operations_manager', 'hr_admin')
    )
  );

CREATE POLICY crm_doctor_smart_visits_insert ON public.crm_doctor_smart_visits
  FOR INSERT TO authenticated
  WITH CHECK (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  );

CREATE POLICY crm_doctor_smart_visits_update ON public.crm_doctor_smart_visits
  FOR UPDATE TO authenticated
  USING (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  )
  WITH CHECK (
    private.can_access_hife_crm()
    AND (
      profile_id = auth.uid()
      OR public.get_app_role() IN ('admin', 'ceo')
    )
  );

CREATE POLICY crm_doctor_smart_visits_delete ON public.crm_doctor_smart_visits
  FOR DELETE TO authenticated
  USING (
    private.can_access_hife_crm()
    AND public.get_app_role() IN ('admin', 'ceo')
  );
