-- Supabase linter 0010_security_definer_view: use security_invoker on public views.
-- Pattern: 20260516120000_v_invoice_aging_security_invoker.sql

-- ── Cash in custody (wholesale dashboard + finance reconciliation) ───────────

CREATE OR REPLACE VIEW public.v_cash_in_custody
WITH (security_invoker = true)
AS
SELECT
  p.id AS rep_profile_id,
  p.full_name,
  p.email,
  p.app_role,
  COALESCE(SUM(cb.balance) FILTER (WHERE cb.currency = 'USD'), 0) AS custody_usd,
  COALESCE(SUM(cb.balance) FILTER (WHERE cb.currency = 'SSP'), 0) AS custody_ssp,
  COALESCE(SUM(cb.balance) FILTER (WHERE cb.currency = 'USD'), 0)
    + COALESCE(
      SUM(cb.balance) FILTER (WHERE cb.currency = 'SSP') / NULLIF(
        (SELECT rate FROM public.forex_rates ORDER BY effective_date DESC NULLS LAST LIMIT 1), 0
      ),
      0
    ) AS custody_usd_equiv
FROM public.profiles p
LEFT JOIN public.custody_balances cb ON cb.profile_id = p.id
WHERE p.app_role IN (
  'sales_representative', 'marketing_representative', 'wholesale_manager', 'cashier'
)
  AND p.status = 'active'
GROUP BY p.id, p.full_name, p.email, p.app_role;

COMMENT ON VIEW public.v_cash_in_custody IS
  'Rep cash custody rollup; security_invoker so custody_balances RLS applies per caller.';

GRANT SELECT ON public.v_cash_in_custody TO authenticated;

CREATE OR REPLACE VIEW public.v_rep_custody_holdings
WITH (security_invoker = true)
AS
SELECT
  rep_profile_id,
  full_name,
  email,
  app_role,
  custody_usd AS unreconciled_usd,
  custody_ssp AS unreconciled_ssp,
  custody_usd_equiv AS unreconciled_cash_holdings
FROM public.v_cash_in_custody
WHERE custody_usd > 0 OR custody_ssp > 0;

COMMENT ON VIEW public.v_rep_custody_holdings IS
  'Non-zero custody rows for finance reconciliation UI; inherits invoker from v_cash_in_custody.';

GRANT SELECT ON public.v_rep_custody_holdings TO authenticated;

-- Managers need all rep balances when querying the view as authenticated (not via definer RPC).
DROP POLICY IF EXISTS "own_balance_select" ON public.custody_balances;
CREATE POLICY "own_balance_select" ON public.custody_balances
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN (
      'accounting_assistant',
      'accountant',
      'auditor',
      'ceo',
      'admin',
      'operations_manager',
      'wholesale_manager',
      'store_manager'
    )
  );

-- ── HIFE CRM field views (psychographics filtered by customers RLS) ───────────

CREATE OR REPLACE VIEW public.v_hife_clinic_field
WITH (security_invoker = true)
AS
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

COMMENT ON VIEW public.v_hife_clinic_field IS
  'Clinic field CRM (no raw psychographics); security_invoker enforces customers RLS.';

CREATE OR REPLACE VIEW public.v_hife_pharmacy_field
WITH (security_invoker = true)
AS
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

COMMENT ON VIEW public.v_hife_pharmacy_field IS
  'Pharmacy field CRM (SR blind fulfillment); security_invoker enforces customers RLS.';

CREATE OR REPLACE VIEW public.v_hife_customer_battlecard
WITH (security_invoker = true)
AS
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
  'Admin battlecard (psychographics); security_invoker enforces customers RLS via can_access_hife_crm.';

GRANT SELECT ON public.v_hife_clinic_field TO authenticated;
GRANT SELECT ON public.v_hife_pharmacy_field TO authenticated;
GRANT SELECT ON public.v_hife_customer_battlecard TO authenticated;
