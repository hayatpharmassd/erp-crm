-- Salary advances: pay employee early from a chosen GL account; recover on next payroll run(s).

-- ----------------------------------------------------------------
-- 1. Table
-- ----------------------------------------------------------------
CREATE TABLE public.employee_salary_advances (
  id                 uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id        uuid            NOT NULL REFERENCES public.employees(id),
  source_account_id  uuid            NOT NULL REFERENCES public.accounts(id),
  currency           public.currency NOT NULL,
  amount             numeric(18, 2)  NOT NULL CHECK (amount > 0),
  outstanding_amount numeric(18, 2)  NOT NULL CHECK (outstanding_amount >= 0),
  advance_date       date            NOT NULL DEFAULT CURRENT_DATE,
  note               text,
  status             text            NOT NULL DEFAULT 'outstanding'
    CHECK (status IN ('outstanding', 'settled', 'void')),
  settled_by_run_id  uuid            REFERENCES public.payroll_runs(id) ON DELETE SET NULL,
  created_by         uuid            REFERENCES auth.users(id),
  created_at         timestamptz     NOT NULL DEFAULT now(),
  CONSTRAINT employee_salary_advances_outstanding_lte_amount
    CHECK (outstanding_amount <= amount)
);

CREATE INDEX employee_salary_advances_employee_idx
  ON public.employee_salary_advances (employee_id)
  WHERE status = 'outstanding';

CREATE INDEX employee_salary_advances_source_account_idx
  ON public.employee_salary_advances (source_account_id);

COMMENT ON TABLE public.employee_salary_advances IS
  'Salary paid to staff before payroll; outstanding_amount is recovered via payroll deductions.';

ALTER TABLE public.employee_salary_advances ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin_all" ON public.employee_salary_advances
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.employee_salary_advances
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant', 'ceo'));

-- Mutations only via SECURITY DEFINER RPCs

-- ----------------------------------------------------------------
-- 2. Cashbook source for optional client cashbook lines
-- ----------------------------------------------------------------
ALTER TABLE public.cashbook_entries
  DROP CONSTRAINT IF EXISTS cashbook_entries_source_check;

ALTER TABLE public.cashbook_entries
  ADD CONSTRAINT cashbook_entries_source_check
  CHECK (source IN (
    'manual',
    'expense',
    'collection',
    'transfer',
    'payroll',
    'custody',
    'invoice',
    'ssp_exchange',
    'correction',
    'payable',
    'petty_cash',
    'salary_advance'
  ));

-- ----------------------------------------------------------------
-- 3. Record advance — debit source account, track receivable from employee
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.record_salary_advance(
  p_employee_id       uuid,
  p_source_account_id uuid,
  p_amount            numeric,
  p_advance_date      date DEFAULT CURRENT_DATE,
  p_note              text DEFAULT ''
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role    app_role;
  v_emp     public.employees%ROWTYPE;
  v_acct    public.accounts%ROWTYPE;
  v_amt     numeric := ROUND(COALESCE(p_amount, 0), 2);
  v_id      uuid;
BEGIN
  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Amount must be positive';
  END IF;

  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin', 'accounting_assistant') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot record salary advances', v_role;
  END IF;

  SELECT * INTO v_emp
    FROM public.employees
   WHERE id = p_employee_id AND deleted_at IS NULL AND is_active = true
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Employee not found or inactive';
  END IF;

  SELECT * INTO v_acct FROM public.accounts WHERE id = p_source_account_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source account not found';
  END IF;

  IF v_acct.currency <> v_emp.currency THEN
    RAISE EXCEPTION 'Source account currency (%) must match employee pay currency (%)',
      v_acct.currency, v_emp.currency;
  END IF;

  IF v_acct.balance < v_amt THEN
    RAISE EXCEPTION 'Insufficient balance on %. Available: %, requested: %',
      v_acct.name, v_acct.balance, v_amt;
  END IF;

  UPDATE public.accounts
     SET balance = balance - v_amt
   WHERE id = p_source_account_id;

  INSERT INTO public.employee_salary_advances (
    employee_id,
    source_account_id,
    currency,
    amount,
    outstanding_amount,
    advance_date,
    note,
    status,
    created_by
  ) VALUES (
    p_employee_id,
    p_source_account_id,
    v_emp.currency,
    v_amt,
    v_amt,
    COALESCE(p_advance_date, CURRENT_DATE),
    NULLIF(trim(p_note), ''),
    'outstanding',
    auth.uid()
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION private.record_salary_advance(uuid, uuid, numeric, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.record_salary_advance(uuid, uuid, numeric, date, text) FROM anon;
GRANT EXECUTE ON FUNCTION private.record_salary_advance(uuid, uuid, numeric, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_salary_advance(
  p_employee_id       uuid,
  p_source_account_id uuid,
  p_amount            numeric,
  p_advance_date      date DEFAULT CURRENT_DATE,
  p_note              text DEFAULT ''
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.record_salary_advance(
    p_employee_id, p_source_account_id, p_amount, p_advance_date, p_note
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_salary_advance(uuid, uuid, numeric, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_salary_advance(uuid, uuid, numeric, date, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.record_salary_advance(uuid, uuid, numeric, date, text) TO authenticated;

-- ----------------------------------------------------------------
-- 4. run_payroll — deduct outstanding advances before cash / savings split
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
  v_gross_usd       numeric;
  v_gross_ssp       numeric;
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
    v_gross_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_gross_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;

    SELECT COALESCE(SUM(outstanding_amount), 0) INTO v_advance_usd
      FROM public.employee_salary_advances
     WHERE employee_id = v_emp.id
       AND status = 'outstanding'
       AND currency = 'USD';

    SELECT COALESCE(SUM(outstanding_amount), 0) INTO v_advance_ssp
      FROM public.employee_salary_advances
     WHERE employee_id = v_emp.id
       AND status = 'outstanding'
       AND currency = 'SSP';

    v_net_usd := GREATEST(0, v_gross_usd - v_advance_usd);
    v_net_ssp := GREATEST(0, v_gross_ssp - v_advance_ssp);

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

  -- Settle advances (FIFO) up to gross deduction cap
    IF v_advance_usd > 0 AND v_emp.currency = 'USD' THEN
      v_remaining := LEAST(v_advance_usd, v_gross_usd);
      FOR v_adv IN
        SELECT id, outstanding_amount
          FROM public.employee_salary_advances
         WHERE employee_id = v_emp.id
           AND status = 'outstanding'
           AND currency = 'USD'
         ORDER BY advance_date, created_at
         FOR UPDATE
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_apply := LEAST(v_adv.outstanding_amount, v_remaining);
        IF v_apply > 0 THEN
          UPDATE public.employee_salary_advances SET
            outstanding_amount = outstanding_amount - v_apply,
            status = CASE
              WHEN outstanding_amount - v_apply <= 0 THEN 'settled'
              ELSE 'outstanding'
            END,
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
         WHERE employee_id = v_emp.id
           AND status = 'outstanding'
           AND currency = 'SSP'
         ORDER BY advance_date, created_at
         FOR UPDATE
      LOOP
        EXIT WHEN v_remaining <= 0;
        v_apply := LEAST(v_adv.outstanding_amount, v_remaining);
        IF v_apply > 0 THEN
          UPDATE public.employee_salary_advances SET
            outstanding_amount = outstanding_amount - v_apply,
            status = CASE
              WHEN outstanding_amount - v_apply <= 0 THEN 'settled'
              ELSE 'outstanding'
            END,
            settled_by_run_id = COALESCE(settled_by_run_id, v_run_id)
          WHERE id = v_adv.id;
          v_remaining := v_remaining - v_apply;
        END IF;
      END LOOP;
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
      CASE WHEN v_emp.currency = 'USD' THEN v_advance_usd ELSE v_advance_ssp END,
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

-- audit trigger attachment for new table
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'audit_trigger' AND pronamespace = 'private'::regnamespace) THEN
    DROP TRIGGER IF EXISTS audit_employee_salary_advances ON public.employee_salary_advances;
    CREATE TRIGGER audit_employee_salary_advances
      AFTER INSERT OR UPDATE OR DELETE ON public.employee_salary_advances
      FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();
  ELSIF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_audit_trigger' AND pronamespace = 'public'::regnamespace) THEN
    DROP TRIGGER IF EXISTS audit_employee_salary_advances ON public.employee_salary_advances;
    CREATE TRIGGER audit_employee_salary_advances
      AFTER INSERT OR UPDATE OR DELETE ON public.employee_salary_advances
      FOR EACH ROW EXECUTE FUNCTION public.fn_audit_trigger();
  END IF;
END $$;
