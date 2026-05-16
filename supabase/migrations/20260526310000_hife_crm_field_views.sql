-- HIFE CRM: field-safe views (no psychographic columns) + RLS for clinic/pharmacy rows.

-- ---------------------------------------------------------------------------
-- 1. Clinic field view — detailing strategy only (Black Box §1.2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_hife_clinic_field AS
SELECT
  c.id,
  c.name,
  c.customer_type,
  c.territory_zone,
  c.address_line,
  c.city,
  c.location,
  c.contact_number,
  c.latitude,
  c.longitude,
  c.gps_radius_meters,
  c.gps_verified_at,
  c.crm_status,
  c.hife_external_code,
  c.penetration_go_no_go,
  c.penetration_research_notes,
  c.penetration_checklist,
  c.assigned_mr_employee_id,
  c.assigned_sr_employee_id,
  c.is_active,
  c.created_at,
  c.updated_at,
  CASE
    WHEN COALESCE(c.academic_pride, 0) >= 4 THEN
      'Detailing strategy: Lead with clinical whitepapers.'
    WHEN COALESCE(c.hustle_index, 0) > 3 THEN
      'Detailing strategy: Lead with stock reliability and authentic seal.'
    ELSE
      'Detailing strategy: Balanced clinical and supply message.'
  END AS detailing_strategy
FROM public.customers c
WHERE c.deleted_at IS NULL
  AND c.customer_type = 'clinic';

-- ---------------------------------------------------------------------------
-- 2. Pharmacy field view — SR blind fulfillment (Architecture §3.2)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_hife_pharmacy_field AS
SELECT
  c.id,
  c.name,
  c.customer_type,
  c.territory_zone,
  c.address_line,
  c.city,
  c.location,
  c.contact_number,
  c.latitude,
  c.longitude,
  c.gps_radius_meters,
  c.crm_status,
  c.hife_external_code,
  c.penetration_go_no_go,
  c.penetration_checklist,
  c.assigned_sr_employee_id,
  c.is_active,
  c.created_at,
  c.updated_at
FROM public.customers c
WHERE c.deleted_at IS NULL
  AND c.customer_type = 'pharmacy';

-- Admin battlecard view (from foundation migration; recreate if missing)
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

-- ---------------------------------------------------------------------------
-- 3. Grants — authenticated read on field views
-- ---------------------------------------------------------------------------
GRANT SELECT ON public.v_hife_clinic_field TO authenticated;
GRANT SELECT ON public.v_hife_pharmacy_field TO authenticated;
GRANT SELECT ON public.v_hife_customer_battlecard TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS — allow CRM roles to read HIFE customer rows (psychographics on base table)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.can_access_hife_crm()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public
AS $$
  SELECT public.get_app_role() IN (
    'admin', 'ceo', 'hr_admin', 'accountant', 'accounting_assistant',
    'wholesale_manager', 'operations_manager', 'cashier'
  );
$$;

REVOKE ALL ON FUNCTION private.can_access_hife_crm() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_access_hife_crm() TO authenticated;

DROP POLICY IF EXISTS "hife_crm_read_customers" ON public.customers;
CREATE POLICY "hife_crm_read_customers" ON public.customers
  FOR SELECT TO authenticated
  USING (
    private.can_access_hife_crm()
    AND deleted_at IS NULL
    AND customer_type IN ('clinic', 'pharmacy')
  );
