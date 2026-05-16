-- =============================================================================
-- PROPOSED (NOT APPLIED) — HIFE CRM foundation on shared `customers` + `employees`
-- Review with team before: supabase db push / supabase migration up
--
-- Maps:
--   Pharmacy (HIFE)  → customers.customer_type = 'pharmacy'
--   Clinic / HCP site → customers.customer_type = 'clinic' (existing)
--   Sales / Medical rep → employees.id (assigned_mr_employee_id / assigned_sr_employee_id)
--
-- Psychographics (Architecture §1.1): admin-only, on clinic/HCP rows — not shown to MR/SR field apps
-- Market research (HIFE_Market_Research.txt): penetration_checklist JSONB + summary fields
-- Security Black Box (Architecture §4): deferred to next migration (see bottom comments)
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. customer_type — add 'pharmacy' (clinic already allowed)
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_customer_type_check;

ALTER TABLE public.customers
  ADD CONSTRAINT customers_customer_type_check
  CHECK (customer_type IN (
    'retail',
    'wholesale',
    'employee',
    'clinic',      -- HCP / clinic site (MR module, psychographics)
    'pharmacy',    -- HIFE pharmacy (SR blind fulfillment)
    'other'
  ));

COMMENT ON COLUMN public.customers.customer_type IS
  'Master party type. HIFE: clinic = MR/HCP site; pharmacy = SR fulfillment. Legacy: retail, wholesale, employee.';

-- ---------------------------------------------------------------------------
-- 2. CRM identity & geo (Architecture §2.1 GPS unlock, §3.2 blind fulfillment)
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,

  ADD COLUMN IF NOT EXISTS hife_external_code text,
  ADD COLUMN IF NOT EXISTS territory_zone text,
  ADD COLUMN IF NOT EXISTS address_line text,
  ADD COLUMN IF NOT EXISTS city text DEFAULT 'Juba',

  ADD COLUMN IF NOT EXISTS latitude numeric(10, 7),
  ADD COLUMN IF NOT EXISTS longitude numeric(10, 7),
  ADD COLUMN IF NOT EXISTS gps_radius_meters integer NOT NULL DEFAULT 200,
  ADD COLUMN IF NOT EXISTS gps_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS gps_verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,

  -- Link to payroll / commercial reps (NOT duplicate sales_reps table)
  ADD COLUMN IF NOT EXISTS assigned_mr_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_sr_employee_id uuid
    REFERENCES public.employees(id) ON DELETE SET NULL,

  -- Optional: pharmacy linked to clinic that generates demand (SR never sees HCP name in app layer)
  ADD COLUMN IF NOT EXISTS source_clinic_customer_id uuid
    REFERENCES public.customers(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.customers.assigned_mr_employee_id IS
  'Medical representative (employees row) owning this clinic/HCP account.';
COMMENT ON COLUMN public.customers.assigned_sr_employee_id IS
  'Sales representative (employees row) for pharmacy fulfillment in this zone.';
COMMENT ON COLUMN public.customers.source_clinic_customer_id IS
  'Optional CRM link: pharmacy supplied from a clinic commitment; enforce blind SR UI in application.';
COMMENT ON COLUMN public.customers.gps_radius_meters IS
  'MR GPS unlock radius (Architecture default 200m).';

-- ---------------------------------------------------------------------------
-- 3. Psychographic scoring — Architecture §1.1 (hidden from field; admin / battlecard only)
--    Intended for customer_type = clinic (HCP). Nullable for pharmacies.
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS hustle_index smallint,
  ADD COLUMN IF NOT EXISTS academic_pride smallint,
  ADD COLUMN IF NOT EXISTS integrity_score smallint,
  ADD COLUMN IF NOT EXISTS psychographics_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS psychographics_updated_by uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_hustle_index_check,
  DROP CONSTRAINT IF EXISTS customers_academic_pride_check,
  DROP CONSTRAINT IF EXISTS customers_integrity_score_check;

ALTER TABLE public.customers
  ADD CONSTRAINT customers_hustle_index_check
    CHECK (hustle_index IS NULL OR hustle_index BETWEEN 1 AND 5),
  ADD CONSTRAINT customers_academic_pride_check
    CHECK (academic_pride IS NULL OR academic_pride BETWEEN 1 AND 5),
  ADD CONSTRAINT customers_integrity_score_check
    CHECK (integrity_score IS NULL OR integrity_score BETWEEN 1 AND 5);

COMMENT ON COLUMN public.customers.hustle_index IS
  'HIFE psychographic 1–5: sensitivity to commercial incentives (admin-only).';
COMMENT ON COLUMN public.customers.academic_pride IS
  'HIFE psychographic 1–5: values clinical purity / research (admin-only).';
COMMENT ON COLUMN public.customers.integrity_score IS
  'HIFE psychographic 1–5: resistance to parallel imports (admin-only).';

-- ---------------------------------------------------------------------------
-- 4. Market penetration research (HIFE_Market_Research.txt checklist)
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS penetration_checklist jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS penetration_go_no_go text,
  ADD COLUMN IF NOT EXISTS penetration_research_notes text,
  ADD COLUMN IF NOT EXISTS penetration_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS penetration_completed_by uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_penetration_go_no_go_check;

ALTER TABLE public.customers
  ADD CONSTRAINT customers_penetration_go_no_go_check
  CHECK (
    penetration_go_no_go IS NULL
    OR penetration_go_no_go IN ('go', 'no_go', 'hold')
  );

COMMENT ON COLUMN public.customers.penetration_checklist IS
  'Structured answers for Market Penetration Checklist sections 1–13. Suggested keys:
   market_size, regulatory, patient_insights, prescriber_insights, pharmacy_channel,
   distributor, competitor_mapping, pricing_margins, supply_chain, marketing_landscape,
   barriers, opportunities, go_no_go_items (object with boolean/checklist fields).';

-- ---------------------------------------------------------------------------
-- 5. HIFE CRM status flags (operational; distinct from is_active accounting flag)
-- ---------------------------------------------------------------------------
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS crm_status text NOT NULL DEFAULT 'prospect';

ALTER TABLE public.customers
  DROP CONSTRAINT IF EXISTS customers_crm_status_check;

ALTER TABLE public.customers
  ADD CONSTRAINT customers_crm_status_check
  CHECK (crm_status IN (
    'prospect',
    'research_in_progress',
    'approved',
    'active',
    'on_hold',
    'churned'
  ));

-- ---------------------------------------------------------------------------
-- 6. Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_customers_customer_type
  ON public.customers (customer_type)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_customers_territory_zone
  ON public.customers (territory_zone)
  WHERE deleted_at IS NULL AND territory_zone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_assigned_mr
  ON public.customers (assigned_mr_employee_id)
  WHERE deleted_at IS NULL AND assigned_mr_employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_assigned_sr
  ON public.customers (assigned_sr_employee_id)
  WHERE deleted_at IS NULL AND assigned_sr_employee_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_geo
  ON public.customers (latitude, longitude)
  WHERE deleted_at IS NULL AND latitude IS NOT NULL AND longitude IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_hife_external_code
  ON public.customers (hife_external_code)
  WHERE hife_external_code IS NOT NULL AND deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 7. updated_at trigger
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_customers_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_customers_updated_at();

-- ---------------------------------------------------------------------------
-- 8. Helper view — battlecard strategy (Architecture §1.2) — admin / war room only
--     Field apps must NOT expose psychographic columns (enforce via API/RLS next step)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_hife_customer_battlecard AS
SELECT
  c.id AS customer_id,
  c.name,
  c.customer_type,
  c.territory_zone,
  c.hustle_index,
  c.academic_pride,
  c.integrity_score,
  CASE
    WHEN COALESCE(c.academic_pride, 0) >= 4 THEN
      'Detailing strategy: Lead with clinical whitepapers.'
    WHEN COALESCE(c.hustle_index, 0) > 3 THEN
      'Detailing strategy: Lead with stock reliability and authentic seal.'
    ELSE
      'Detailing strategy: Balanced clinical and supply message.'
  END AS strategy_script,
  c.assigned_mr_employee_id,
  c.assigned_sr_employee_id
FROM public.customers c
WHERE c.deleted_at IS NULL
  AND c.customer_type = 'clinic';

COMMENT ON VIEW public.v_hife_customer_battlecard IS
  'Admin-only battlecard logic from Architecture §1.2. Do not grant SELECT to MR/SR roles.';

-- ---------------------------------------------------------------------------
-- 9. Optional: extend import_erp_invoices to accept pharmacy/clinic types
--     (only if ERP import should create HIFE rows — review before enabling)
-- ---------------------------------------------------------------------------
-- No change in this migration; ERP import hard-codes customer_type in RPC today.

-- =============================================================================
-- NEXT MIGRATION (Security Black Box — Architecture §4) — NOT IN THIS FILE
-- =============================================================================
-- Proposed tables (for your approval in step 2):
--
-- A) crm_profile_access_log
--    id, profile_id, customer_id, accessed_at, device_lat, device_lng,
--    access_granted boolean, deny_reason text
--    → Rate limit: >10 HCP profile views in 5 minutes → suspend profile
--
-- B) crm_security_events
--    id, profile_id, event_type (rate_limit|time_fence|gps_mismatch|screenshot_attempt),
--    payload jsonb, created_at
--
-- C) profiles extensions (or system_settings):
--    crm_suspended_until timestamptz, crm_suspend_reason text
--
-- D) RLS policies:
--    - MR: SELECT customers WHERE customer_type='clinic' AND gps proximity (app-enforced + optional RPC)
--    - SR: SELECT customers WHERE customer_type='pharmacy' WITHOUT psychographic columns (column-level or view)
--    - Time fence: 7:00–20:00 Africa/Juba (server-side check in RPC)
--
-- E) Transaction tables (later):
--    crm_commitments (mr_employee_id, clinic_customer_id, pharmacy_customer_id, product, qty, ...)
--    → links to invoice_id when fulfilled
--
-- F) Marketing (HIFE_Marketing_Plan.txt) — separate campaign tables, not on customers:
--    crm_campaigns, crm_campaign_influencers, etc.
-- =============================================================================
