-- Payroll & HR: hr_admin role, staff activate/deactivate with profile suspension,
-- HR-only write access, EOS helper, CRM commitment stub for sales-target bonuses.

-- ----------------------------------------------------------------
-- 1. employees — termination date for EOS
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS termination_date date;

COMMENT ON COLUMN public.employees.termination_date IS
  'Set when employee is deactivated; used for end-of-service accrual.';

-- ----------------------------------------------------------------
-- 3. crm_commitments (stub — HIFE MR→SR handoff; bonuses link here later)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.crm_commitments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id         uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  customer_id         uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  product_name        text,
  quantity            numeric(18, 4),
  target_bonus_amount numeric(18, 2) NOT NULL DEFAULT 0,
  currency            public.currency NOT NULL DEFAULT 'USD',
  status              text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'fulfilled', 'cancelled')),
  period_month        text,
  notes               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.crm_commitments ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.crm_commitments IS
  'HIFE CRM commitments (MR targets). Sales-target payroll bonuses may reference rows here.';

-- ----------------------------------------------------------------
-- 4. payroll_run_items — optional CRM link for sales-target bonus
-- ----------------------------------------------------------------
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS bonus_sales_target_crm_commitment_id uuid
    REFERENCES public.crm_commitments(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.payroll_run_items.bonus_sales_target_crm_commitment_id IS
  'When set, sales_target bonus was sourced from crm_commitments (audit trail).';

-- ----------------------------------------------------------------
-- 5. HR payroll write roles helper
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.can_manage_payroll_hr()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path = public
AS $$
  SELECT public.get_app_role() IN ('hr_admin', 'accountant', 'ceo', 'admin');
$$;

REVOKE ALL ON FUNCTION private.can_manage_payroll_hr() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.can_manage_payroll_hr() TO authenticated;

-- ----------------------------------------------------------------
-- 6. End-of-service accrual (completed years × monthly salary)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_end_of_service_payment(p_employee_id uuid)
  RETURNS numeric
  LANGUAGE plpgsql
  STABLE
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_emp public.employees%ROWTYPE;
  v_end   date;
  v_months integer;
  v_years  integer;
  v_monthly numeric;
BEGIN
  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND deleted_at IS NULL;
  IF NOT FOUND OR v_emp.hire_date IS NULL THEN
    RETURN 0;
  END IF;

  v_end := COALESCE(v_emp.termination_date, CURRENT_DATE);
  IF v_end < v_emp.hire_date THEN
    RETURN 0;
  END IF;

  v_months := (
    (EXTRACT(YEAR FROM age(v_end, v_emp.hire_date))::integer * 12)
    + EXTRACT(MONTH FROM age(v_end, v_emp.hire_date))::integer
  );
  v_years := v_months / 12;
  IF v_years <= 0 THEN
    RETURN 0;
  END IF;

  v_monthly := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE v_emp.salary_ssp END;
  RETURN ROUND(v_years * v_monthly, 2);
END;
$$;

REVOKE ALL ON FUNCTION public.compute_end_of_service_payment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.compute_end_of_service_payment(uuid) TO authenticated;

-- ----------------------------------------------------------------
-- 7. set_employee_active — toggle + suspend linked login (CRM & accounting access)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_employee_active(
  p_employee_id uuid,
  p_is_active   boolean
)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_role   app_role;
  v_emp    public.employees%ROWTYPE;
  v_profile_id uuid;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT app_role INTO v_role FROM public.profiles WHERE id = v_caller;
  IF v_role NOT IN ('hr_admin', 'accountant', 'ceo', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: cannot change employee status';
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found';
  END IF;

  UPDATE public.employees SET
    is_active = p_is_active,
    termination_date = CASE
      WHEN p_is_active THEN NULL
      ELSE COALESCE(termination_date, CURRENT_DATE)
    END
  WHERE id = p_employee_id;

  v_profile_id := v_emp.profile_id;

  IF v_profile_id IS NULL AND v_emp.email IS NOT NULL AND btrim(v_emp.email) <> '' THEN
    SELECT p.id INTO v_profile_id
      FROM public.profiles p
     WHERE lower(btrim(p.email)) = lower(btrim(v_emp.email))
     LIMIT 1;
  END IF;

  IF v_profile_id IS NOT NULL THEN
    IF p_is_active THEN
      UPDATE public.profiles SET
        status = 'active',
        status_note = NULL,
        modules_access = COALESCE(modules_access, '{}'::jsonb)
      WHERE id = v_profile_id AND status = 'suspended';
    ELSE
      UPDATE public.profiles SET
        status = 'suspended',
        status_note = COALESCE(
          NULLIF(btrim(status_note), ''),
          'Payroll: employee deactivated — CRM and accounting access revoked.'
        ),
        modules_access = '{}'::jsonb
      WHERE id = v_profile_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'employee_id', p_employee_id,
    'is_active', p_is_active,
    'profile_suspended', (v_profile_id IS NOT NULL AND NOT p_is_active)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_employee_active(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_employee_active(uuid, boolean) TO authenticated;

-- ----------------------------------------------------------------
-- 8. employees RLS — HR roles manage; admin retains policy
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "hr_manage_employees" ON public.employees;
CREATE POLICY "hr_manage_employees" ON public.employees
  FOR ALL TO authenticated
  USING (private.can_manage_payroll_hr())
  WITH CHECK (private.can_manage_payroll_hr());

-- ----------------------------------------------------------------
-- 9. payroll_runs / payroll_run_items — HR write
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "hr_manage_payroll_runs" ON public.payroll_runs;
CREATE POLICY "hr_manage_payroll_runs" ON public.payroll_runs
  FOR ALL TO authenticated
  USING (private.can_manage_payroll_hr())
  WITH CHECK (private.can_manage_payroll_hr());

DROP POLICY IF EXISTS "hr_manage_payroll_run_items" ON public.payroll_run_items;
CREATE POLICY "hr_manage_payroll_run_items" ON public.payroll_run_items
  FOR ALL TO authenticated
  USING (private.can_manage_payroll_hr())
  WITH CHECK (private.can_manage_payroll_hr());

-- crm_commitments — HR read for payroll linking (write deferred to CRM module)
DROP POLICY IF EXISTS "hr_read_crm_commitments" ON public.crm_commitments;
CREATE POLICY "hr_read_crm_commitments" ON public.crm_commitments
  FOR SELECT TO authenticated
  USING (private.can_manage_payroll_hr());

-- ----------------------------------------------------------------
-- 10. run_payroll — HR roles + bonus CRM id + EOS from disbursement JSON
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.run_payroll(
  month_label      text,
  run_by_id        uuid,
  p_disbursement   jsonb DEFAULT '[]'::jsonb
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role            app_role;
  v_run_id          uuid;
  v_payroll_acct_id uuid;
  v_total_usd       numeric := 0;
  v_total_ssp       numeric := 0;
  v_emp             public.employees%ROWTYPE;
  v_base_usd        numeric;
  v_base_ssp        numeric;
  v_bonus_ye        numeric;
  v_bonus_st        numeric;
  v_bonus_eom       numeric;
  v_bonus_eos       numeric;
  v_bonus_total     numeric;
  v_gross_usd       numeric;
  v_gross_ssp       numeric;
  v_tax_usd         numeric;
  v_tax_ssp         numeric;
  v_other_usd       numeric;
  v_other_ssp       numeric;
  v_advance_usd     numeric;
  v_advance_ssp     numeric;
  v_net_usd         numeric;
  v_net_ssp         numeric;
  v_cash_u          numeric;
  v_cash_s          numeric;
  v_sav_u           numeric := 0;
  v_sav_s           numeric := 0;
  v_raw             text;
  v_req             numeric;
  v_payable_id      uuid;
  v_adv             record;
  v_apply           numeric;
  v_remaining       numeric;
  v_line            jsonb;
  v_crm_commitment_id uuid;
  v_crm_bonus       numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('hr_admin', 'accountant', 'ceo', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot run payroll', v_role;
  END IF;

  SELECT id INTO v_payroll_acct_id
    FROM public.accounts
   WHERE name = 'Payroll Account' AND is_system = true
   LIMIT 1;

  IF v_payroll_acct_id IS NULL THEN
    RAISE EXCEPTION 'System account "Payroll Account" not found';
  END IF;

  INSERT INTO public.payroll_runs (month_label, status, run_by, total_amount_usd, total_amount_ssp)
  VALUES (month_label, 'draft', run_by_id, 0, 0)
  RETURNING id INTO v_run_id;

  FOR v_emp IN
    SELECT * FROM public.employees
     WHERE is_active = true AND deleted_at IS NULL
  LOOP
    v_bonus_ye := 0;
    v_bonus_st := 0;
    v_bonus_eom := 0;
    v_bonus_eos := 0;
    v_crm_commitment_id := NULL;

    SELECT elem INTO v_line
      FROM jsonb_array_elements(COALESCE(p_disbursement, '[]'::jsonb)) elem
     WHERE (elem->>'employee_id')::uuid = v_emp.id
     LIMIT 1;

    IF v_line IS NOT NULL THEN
      v_bonus_ye  := GREATEST(0, COALESCE(NULLIF(v_line->>'bonus_year_end', '')::numeric, 0));
      v_bonus_st  := GREATEST(0, COALESCE(NULLIF(v_line->>'bonus_sales_target', '')::numeric, 0));
      v_bonus_eom := GREATEST(0, COALESCE(NULLIF(v_line->>'bonus_employee_of_month', '')::numeric, 0));
      v_bonus_eos := GREATEST(0, COALESCE(NULLIF(v_line->>'end_of_service_payment', '')::numeric, 0));

      IF NULLIF(v_line->>'bonus_sales_target_crm_commitment_id', '') IS NOT NULL THEN
        v_crm_commitment_id := (v_line->>'bonus_sales_target_crm_commitment_id')::uuid;
        SELECT target_bonus_amount INTO v_crm_bonus
          FROM public.crm_commitments
         WHERE id = v_crm_commitment_id
           AND employee_id = v_emp.id
           AND status IN ('open', 'fulfilled');
        IF FOUND AND v_crm_bonus > 0 AND v_bonus_st = 0 THEN
          v_bonus_st := v_crm_bonus;
        END IF;
      END IF;
    END IF;

    IF v_bonus_eos = 0 AND COALESCE((v_line->>'apply_calculated_eos')::boolean, false) THEN
      v_bonus_eos := public.compute_end_of_service_payment(v_emp.id);
    END IF;

    v_bonus_total := v_bonus_ye + v_bonus_st + v_bonus_eom + v_bonus_eos;
    v_base_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_base_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;
    v_gross_usd := v_base_usd + CASE WHEN v_emp.currency = 'USD' THEN v_bonus_total ELSE 0 END;
    v_gross_ssp := v_base_ssp + CASE WHEN v_emp.currency = 'SSP' THEN v_bonus_total ELSE 0 END;

    v_tax_usd := ROUND(v_gross_usd * COALESCE(v_emp.tax_percentage, 0) / 100.0, 2);
    v_tax_ssp := ROUND(v_gross_ssp * COALESCE(v_emp.tax_percentage, 0) / 100.0, 2);
    v_other_usd := CASE WHEN v_emp.currency = 'USD' THEN COALESCE(v_emp.other_deductions, 0) ELSE 0 END;
    v_other_ssp := CASE WHEN v_emp.currency = 'SSP' THEN COALESCE(v_emp.other_deductions, 0) ELSE 0 END;

    SELECT COALESCE(SUM(outstanding_amount), 0) INTO v_advance_usd
      FROM public.employee_salary_advances
     WHERE employee_id = v_emp.id AND status = 'outstanding' AND currency = 'USD';

    SELECT COALESCE(SUM(outstanding_amount), 0) INTO v_advance_ssp
      FROM public.employee_salary_advances
     WHERE employee_id = v_emp.id AND status = 'outstanding' AND currency = 'SSP';

    v_net_usd := GREATEST(0, v_gross_usd - v_tax_usd - v_other_usd - v_advance_usd);
    v_net_ssp := GREATEST(0, v_gross_ssp - v_tax_ssp - v_other_ssp - v_advance_ssp);

    v_cash_u := v_net_usd;
    v_cash_s := v_net_ssp;
    v_sav_u := 0;
    v_sav_s := 0;

    IF v_emp.currency = 'USD' AND v_net_usd > 0 THEN
      v_raw := v_line->>'cash_paid';
      IF v_raw IS NOT NULL AND btrim(v_raw) <> '' THEN
        v_req := ROUND(v_raw::numeric, 2);
        v_req := GREATEST(0, LEAST(v_req, v_net_usd));
        v_cash_u := v_req;
        v_sav_u := ROUND(v_net_usd - v_req, 2);
      END IF;
    END IF;

    IF v_advance_usd > 0 AND v_emp.currency = 'USD' THEN
      v_remaining := LEAST(v_advance_usd, v_gross_usd);
      FOR v_adv IN
        SELECT id, outstanding_amount
          FROM public.employee_salary_advances
         WHERE employee_id = v_emp.id AND status = 'outstanding' AND currency = 'USD'
         ORDER BY advance_date, created_at
         FOR UPDATE
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_apply := LEAST(v_adv.outstanding_amount, v_remaining);
        IF v_apply > 0 THEN
          UPDATE public.employee_salary_advances SET
            outstanding_amount = outstanding_amount - v_apply,
            status = CASE WHEN outstanding_amount - v_apply <= 0 THEN 'settled' ELSE 'outstanding' END,
            settled_by_run_id = COALESCE(settled_by_run_id, v_run_id)
          WHERE id = v_adv.id;
          v_remaining := v_remaining - v_apply;
        END IF;
      END LOOP;
    END IF;

    IF v_advance_ssp > 0 AND v_emp.currency = 'SSP' THEN
      v_remaining := LEAST(v_advance_ssp, v_gross_ssp);
      FOR v_adv IN
        SELECT id, outstanding_amount
          FROM public.employee_salary_advances
         WHERE employee_id = v_emp.id AND status = 'outstanding' AND currency = 'SSP'
         ORDER BY advance_date, created_at
         FOR UPDATE
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_apply := LEAST(v_adv.outstanding_amount, v_remaining);
        IF v_apply > 0 THEN
          UPDATE public.employee_salary_advances SET
            outstanding_amount = outstanding_amount - v_apply,
            status = CASE WHEN outstanding_amount - v_apply <= 0 THEN 'settled' ELSE 'outstanding' END,
            settled_by_run_id = COALESCE(settled_by_run_id, v_run_id)
          WHERE id = v_adv.id;
          v_remaining := v_remaining - v_apply;
        END IF;
      END LOOP;
    END IF;

    IF v_sav_u > 0 THEN
      SELECT savings_payable_id INTO v_payable_id FROM public.employees WHERE id = v_emp.id FOR UPDATE;
      IF v_payable_id IS NULL THEN
        INSERT INTO public.payables (
          vendor_name, date, description, amount_usd, amount_ssp, outstanding_usd,
          status, payable_kind, employee_id, created_by
        ) VALUES (
          'Employee savings — ' || v_emp.full_name, CURRENT_DATE,
          'Internal staff savings balance', 0, 0, 0, 'pending', 'employee_savings', v_emp.id, run_by_id
        ) RETURNING id INTO v_payable_id;
        UPDATE public.employees SET savings_payable_id = v_payable_id WHERE id = v_emp.id;
      END IF;
      UPDATE public.payables SET
        amount_usd = amount_usd + v_sav_u,
        outstanding_usd = outstanding_usd + v_sav_u,
        description = left(
          COALESCE(description, '') || E'\nPayroll ' || month_label || ': +' || v_sav_u::text || ' to savings', 2000
        )
      WHERE id = v_payable_id;
    END IF;

    INSERT INTO public.payroll_run_items (
      payroll_run_id, employee_id,
      salary_usd, salary_ssp,
      gross_pay_usd, gross_pay_ssp,
      tax_deduction, other_deduction,
      bonus_year_end, bonus_sales_target, bonus_employee_of_month, end_of_service_payment,
      bonus_sales_target_crm_commitment_id,
      deductions,
      net_pay_usd, net_pay_ssp,
      currency,
      paid_in_cash_usd, paid_in_cash_ssp,
      credited_to_savings_usd, credited_to_savings_ssp
    ) VALUES (
      v_run_id, v_emp.id,
      v_emp.salary_usd, v_emp.salary_ssp,
      v_gross_usd, v_gross_ssp,
      v_tax_usd + v_tax_ssp, v_other_usd + v_other_ssp,
      v_bonus_ye, v_bonus_st, v_bonus_eom, v_bonus_eos,
      v_crm_commitment_id,
      (v_tax_usd + v_tax_ssp) + (v_other_usd + v_other_ssp)
        + CASE WHEN v_emp.currency = 'USD' THEN v_advance_usd ELSE v_advance_ssp END,
      v_net_usd, v_net_ssp,
      v_emp.currency,
      v_cash_u, v_cash_s,
      v_sav_u, v_sav_s
    );

    v_total_usd := v_total_usd + v_cash_u;
    v_total_ssp := v_total_ssp + v_cash_s;
  END LOOP;

  UPDATE public.payroll_runs
     SET total_amount_usd = v_total_usd, total_amount_ssp = v_total_ssp
   WHERE id = v_run_id;

  IF v_total_usd > 0 THEN
    UPDATE public.accounts SET balance = balance - v_total_usd WHERE id = v_payroll_acct_id;
  END IF;

  RETURN v_run_id;
END;
$$;
