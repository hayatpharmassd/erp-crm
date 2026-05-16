-- Employee savings: linked payable per employee, payroll cash vs savings split (USD net),
-- RLS so employee_savings payables are visible only to admin, ceo, accountant, auditor.
-- Manual deposit RPC for additional savings (privileged roles).

-- ----------------------------------------------------------------
-- 1. Schema
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS savings_payable_id uuid REFERENCES public.payables(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS employees_savings_payable_id_idx
  ON public.employees (savings_payable_id) WHERE savings_payable_id IS NOT NULL;

ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS paid_in_cash_usd numeric(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS paid_in_cash_ssp numeric(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credited_to_savings_usd numeric(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS credited_to_savings_ssp numeric(18, 2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.employees.savings_payable_id IS
  'Liability payable row (payable_kind = employee_savings) holding this employee''s internal savings balance.';
COMMENT ON COLUMN public.payroll_run_items.paid_in_cash_usd IS
  'Portion of net USD actually paid out as cash this run.';
COMMENT ON COLUMN public.payroll_run_items.credited_to_savings_usd IS
  'Portion of net USD credited to employee internal savings payable (remainder of net minus cash).';

-- ----------------------------------------------------------------
-- 2. Payables RLS — narrow employee_savings to privileged finance roles
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "read_roles_select" ON public.payables;
CREATE POLICY "read_roles_select" ON public.payables
  FOR SELECT TO authenticated
  USING (
    (
      COALESCE(payable_kind, 'supplier') <> 'employee_savings'
      AND public.get_app_role() IN (
        'accountant', 'auditor', 'ceo', 'accounting_assistant', 'operations_manager',
        'wholesale_manager', 'admin'
      )
    )
    OR (
      payable_kind = 'employee_savings'
      AND public.get_app_role() IN ('admin', 'ceo', 'accountant', 'auditor')
    )
  );

DROP POLICY IF EXISTS "asst_insert" ON public.payables;
CREATE POLICY "asst_insert" ON public.payables
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_app_role() = 'accounting_assistant'
    AND COALESCE(payable_kind, 'supplier') <> 'employee_savings'
  );

DROP POLICY IF EXISTS "asst_update" ON public.payables;
CREATE POLICY "asst_update" ON public.payables
  FOR UPDATE TO authenticated
  USING (
    public.get_app_role() = 'accounting_assistant'
    AND COALESCE(payable_kind, 'supplier') <> 'employee_savings'
  )
  WITH CHECK (
    public.get_app_role() = 'accounting_assistant'
    AND COALESCE(payable_kind, 'supplier') <> 'employee_savings'
  );

DROP POLICY IF EXISTS "privileged_employee_savings_insert" ON public.payables;
DROP POLICY IF EXISTS "privileged_employee_savings_update" ON public.payables;

CREATE POLICY "privileged_employee_savings_insert" ON public.payables
  FOR INSERT TO authenticated
  WITH CHECK (
    payable_kind = 'employee_savings'
    AND public.get_app_role() IN ('admin', 'ceo', 'accountant', 'auditor')
  );

CREATE POLICY "privileged_employee_savings_update" ON public.payables
  FOR UPDATE TO authenticated
  USING (
    payable_kind = 'employee_savings'
    AND public.get_app_role() IN ('admin', 'ceo', 'accountant', 'auditor')
  )
  WITH CHECK (
    payable_kind = 'employee_savings'
    AND public.get_app_role() IN ('admin', 'ceo', 'accountant', 'auditor')
  );

-- ----------------------------------------------------------------
-- 3. Manual deposit (USD liability) — privileged roles only
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.employee_savings_manual_deposit(
  p_employee_id uuid,
  p_amount_usd  numeric,
  p_note        text
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role         app_role;
  v_payable_id   uuid;
  v_name         text;
  v_amt          numeric := ROUND(COALESCE(p_amount_usd, 0), 2);
BEGIN
  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;

  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('admin', 'ceo', 'accountant', 'auditor') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT full_name INTO v_name FROM employees WHERE id = p_employee_id AND deleted_at IS NULL AND is_active = true;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'Employee not found or inactive';
  END IF;

  SELECT savings_payable_id INTO v_payable_id FROM employees WHERE id = p_employee_id FOR UPDATE;

  IF v_payable_id IS NULL THEN
    INSERT INTO public.payables (
      vendor_name, date, description, amount_usd, amount_ssp, outstanding_usd,
      status, payable_kind, employee_id, created_by
    ) VALUES (
      'Employee savings — ' || v_name,
      CURRENT_DATE,
      COALESCE(NULLIF(trim(p_note), ''), 'Manual savings deposit'),
      0, 0, 0,
      'pending',
      'employee_savings',
      p_employee_id,
      auth.uid()
    ) RETURNING id INTO v_payable_id;

    UPDATE employees SET savings_payable_id = v_payable_id WHERE id = p_employee_id;
  END IF;

  UPDATE public.payables SET
    amount_usd = amount_usd + v_amt,
    outstanding_usd = outstanding_usd + v_amt,
    description = CASE
      WHEN trim(p_note) <> '' THEN
        left(COALESCE(description, '') || E'\nDeposit +' || v_amt::text || ' — ' || trim(p_note), 2000)
      ELSE
        left(COALESCE(description, '') || E'\nDeposit +' || v_amt::text, 2000)
    END
  WHERE id = v_payable_id;
END;
$$;

REVOKE ALL ON FUNCTION private.employee_savings_manual_deposit(uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.employee_savings_manual_deposit(uuid, numeric, text) FROM anon;
GRANT EXECUTE ON FUNCTION private.employee_savings_manual_deposit(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.employee_savings_manual_deposit(
  p_employee_id uuid,
  p_amount_usd  numeric,
  p_note        text DEFAULT ''
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.employee_savings_manual_deposit(p_employee_id, p_amount_usd, p_note);
END;
$$;

REVOKE ALL ON FUNCTION public.employee_savings_manual_deposit(uuid, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.employee_savings_manual_deposit(uuid, numeric, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.employee_savings_manual_deposit(uuid, numeric, text) TO authenticated;

-- ----------------------------------------------------------------
-- 4. run_payroll — optional JSON disbursement (cash vs internal savings, USD net only)
--    p_disbursement: [{"employee_id":"<uuid>","cash_paid":123.45}, ...]
--    Omitted employees = full net paid as cash. SSP employees always full cash.
-- ----------------------------------------------------------------
DROP FUNCTION IF EXISTS public.run_payroll(text, uuid);
DROP FUNCTION IF EXISTS private.run_payroll(text, uuid);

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
  IF v_role NOT IN ('accountant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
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

  FOR v_emp IN SELECT * FROM public.employees WHERE is_active = true AND deleted_at IS NULL LOOP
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
      SELECT savings_payable_id INTO v_payable_id FROM public.employees WHERE id = v_emp.id FOR UPDATE;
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
