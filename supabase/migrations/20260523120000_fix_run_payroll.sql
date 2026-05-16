-- Restore run_payroll(text, uuid, jsonb) with cash/savings split.
-- Migration 20260519120000 reintroduced a stale 2-arg overload without
-- p_disbursement or paid_in_cash_* columns, which broke payroll runs from the app.

DROP FUNCTION IF EXISTS public.run_payroll(text, uuid);
DROP FUNCTION IF EXISTS public.run_payroll(text, uuid, jsonb);
DROP FUNCTION IF EXISTS private.run_payroll(text, uuid);
DROP FUNCTION IF EXISTS private.run_payroll(text, uuid, jsonb);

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
  v_net_usd         numeric;
  v_net_ssp         numeric;
  v_cash_u          numeric;
  v_cash_s          numeric;
  v_sav_u           numeric := 0;
  v_sav_s           numeric := 0;
  v_raw             text;
  v_req             numeric;
  v_payable_id      uuid;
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
    v_net_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_net_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;

    v_cash_u := v_net_usd;
    v_cash_s := v_net_ssp;
    v_sav_u := 0;
    v_sav_s := 0;

    IF v_emp.currency = 'USD' AND v_net_usd > 0 THEN
      v_raw := NULL;
      SELECT elem->>'cash_paid' INTO v_raw
        FROM jsonb_array_elements(COALESCE(p_disbursement, '[]'::jsonb)) elem
       WHERE (elem->>'employee_id')::uuid = v_emp.id
       LIMIT 1;
      IF v_raw IS NOT NULL AND btrim(v_raw) <> '' THEN
        v_req := ROUND(v_raw::numeric, 2);
        v_req := GREATEST(0, LEAST(v_req, v_net_usd));
        v_cash_u := v_req;
        v_sav_u := ROUND(v_net_usd - v_req, 2);
      END IF;
    END IF;

    IF v_sav_u > 0 THEN
      SELECT savings_payable_id INTO v_payable_id
        FROM public.employees WHERE id = v_emp.id FOR UPDATE;

      IF v_payable_id IS NULL THEN
        INSERT INTO public.payables (
          vendor_name, date, description, amount_usd, amount_ssp, outstanding_usd,
          status, payable_kind, employee_id, created_by
        ) VALUES (
          'Employee savings — ' || v_emp.full_name,
          CURRENT_DATE,
          'Internal staff savings balance',
          0, 0, 0,
          'pending',
          'employee_savings',
          v_emp.id,
          run_by_id
        ) RETURNING id INTO v_payable_id;

        UPDATE public.employees SET savings_payable_id = v_payable_id WHERE id = v_emp.id;
      END IF;

      UPDATE public.payables SET
        amount_usd = amount_usd + v_sav_u,
        outstanding_usd = outstanding_usd + v_sav_u,
        description = left(
          COALESCE(description, '') || E'\nPayroll ' || month_label || ': +' || v_sav_u::text || ' to savings',
          2000
        )
      WHERE id = v_payable_id;
    END IF;

    INSERT INTO public.payroll_run_items (
      payroll_run_id, employee_id,
      salary_usd, salary_ssp,
      deductions,
      net_pay_usd, net_pay_ssp,
      currency,
      paid_in_cash_usd, paid_in_cash_ssp,
      credited_to_savings_usd, credited_to_savings_ssp
    ) VALUES (
      v_run_id, v_emp.id,
      v_emp.salary_usd, v_emp.salary_ssp,
      0,
      v_net_usd, v_net_ssp,
      v_emp.currency,
      v_cash_u, v_cash_s,
      v_sav_u, v_sav_s
    );

    v_total_usd := v_total_usd + v_cash_u;
    v_total_ssp := v_total_ssp + v_cash_s;
  END LOOP;

  UPDATE public.payroll_runs
     SET total_amount_usd = v_total_usd,
         total_amount_ssp = v_total_ssp
   WHERE id = v_run_id;

  IF v_total_usd > 0 THEN
    UPDATE public.accounts SET balance = balance - v_total_usd WHERE id = v_payroll_acct_id;
  END IF;

  RETURN v_run_id;
END;
$$;

REVOKE ALL ON FUNCTION private.run_payroll(text, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.run_payroll(text, uuid, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION private.run_payroll(text, uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.run_payroll(
  month_label      text,
  run_by_id        uuid,
  p_disbursement   jsonb DEFAULT '[]'::jsonb
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.run_payroll($1, $2, $3);
END;
$$;

REVOKE ALL ON FUNCTION public.run_payroll(text, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_payroll(text, uuid, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.run_payroll(text, uuid, jsonb) TO authenticated;
