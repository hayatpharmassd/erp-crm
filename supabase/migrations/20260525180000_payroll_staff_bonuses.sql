-- HR staff management (admin, CEO, accountant) + payroll bonus columns + run_payroll refresh.

-- ----------------------------------------------------------------
-- 1. payroll_run_items — optional bonuses per run
-- ----------------------------------------------------------------
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS bonus_year_end numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bonus_sales_target numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bonus_employee_of_month numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS end_of_service_payment numeric NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.payroll_run_items.bonus_year_end IS 'Year-end bonus included in this pay run.';
COMMENT ON COLUMN public.payroll_run_items.bonus_sales_target IS 'Sales target bonus for this period.';
COMMENT ON COLUMN public.payroll_run_items.bonus_employee_of_month IS 'Employee-of-the-month bonus.';
COMMENT ON COLUMN public.payroll_run_items.end_of_service_payment IS 'End-of-service / separation payment.';

-- ----------------------------------------------------------------
-- 2. employees — HR manage (insert/update; admin policy remains)
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "hr_manage_employees" ON public.employees;
CREATE POLICY "hr_manage_employees" ON public.employees
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo', 'accountant'))
  WITH CHECK (public.get_app_role() IN ('admin', 'ceo', 'accountant'));

DROP POLICY IF EXISTS "read_roles_select" ON public.employees;
CREATE POLICY "read_roles_select" ON public.employees
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant', 'auditor', 'ceo', 'accounting_assistant', 'operations_manager', 'admin'
  ));

-- ----------------------------------------------------------------
-- 3. run_payroll — bonuses, tax/other deductions, advances, savings split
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
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin', 'accounting_assistant') THEN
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

    SELECT elem INTO v_line
      FROM jsonb_array_elements(COALESCE(p_disbursement, '[]'::jsonb)) elem
     WHERE (elem->>'employee_id')::uuid = v_emp.id
     LIMIT 1;

    IF v_line IS NOT NULL THEN
      v_bonus_ye  := GREATEST(0, COALESCE(NULLIF(v_line->>'bonus_year_end', '')::numeric, 0));
      v_bonus_st  := GREATEST(0, COALESCE(NULLIF(v_line->>'bonus_sales_target', '')::numeric, 0));
      v_bonus_eom := GREATEST(0, COALESCE(NULLIF(v_line->>'bonus_employee_of_month', '')::numeric, 0));
      v_bonus_eos := GREATEST(0, COALESCE(NULLIF(v_line->>'end_of_service_payment', '')::numeric, 0));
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
