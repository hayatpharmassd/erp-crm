-- =============================================================
-- Migration: 016_hr_and_docs.sql
-- Purpose:   HR features: payroll deductions, expense receipts,
--            expense approval threshold, petty cash floats,
--            storage bucket.
-- NOTE: ALTER TYPE ADD VALUE runs before the transaction block
--       in Postgres 12+; new value usable when function is CALLED,
--       not within the same transaction.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Expense status enum — add pending_approval
-- ----------------------------------------------------------------
ALTER TYPE public.expense_status ADD VALUE IF NOT EXISTS 'pending_approval';

-- ----------------------------------------------------------------
-- 2. Employee deduction fields
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS tax_percentage       numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS other_deductions     numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS other_deductions_label text    NOT NULL DEFAULT '';

-- ----------------------------------------------------------------
-- 3. Payroll run item deduction tracking
-- ----------------------------------------------------------------
ALTER TABLE public.payroll_run_items
  ADD COLUMN IF NOT EXISTS gross_pay_usd   numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS gross_pay_ssp   numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tax_deduction   numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS other_deduction numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_method  text    NOT NULL DEFAULT 'cash';

-- ----------------------------------------------------------------
-- 4. Expenses — approval tracking
-- ----------------------------------------------------------------
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

-- ----------------------------------------------------------------
-- 5. System settings — expense approval threshold
-- ----------------------------------------------------------------
ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS expense_approval_threshold_usd numeric NOT NULL DEFAULT 500;

-- ----------------------------------------------------------------
-- 6. Petty cash floats
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.petty_cash_floats (
  id              uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  issued_to       uuid          REFERENCES public.profiles(id),
  issued_by       uuid          REFERENCES public.profiles(id),
  amount          numeric       NOT NULL CHECK (amount > 0),
  currency        text          NOT NULL CHECK (currency IN ('USD','SSP')),
  purpose         text,
  date_issued     date          NOT NULL DEFAULT CURRENT_DATE,
  date_returned   date,
  amount_returned numeric       NOT NULL DEFAULT 0,
  amount_spent    numeric       NOT NULL DEFAULT 0,
  status          text          NOT NULL DEFAULT 'open'
                                CHECK (status IN ('open','settled','outstanding')),
  notes           text,
  created_at      timestamptz   NOT NULL DEFAULT now()
);

ALTER TABLE public.petty_cash_floats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read_roles_select" ON public.petty_cash_floats
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accounting_assistant','accountant','auditor','ceo','admin',
    'wholesale_manager','operations_manager'
  ));

CREATE POLICY "aa_insert" ON public.petty_cash_floats
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN ('accounting_assistant','admin'));

CREATE POLICY "aa_update" ON public.petty_cash_floats
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() IN ('accounting_assistant','admin'))
  WITH CHECK (public.get_app_role() IN ('accounting_assistant','admin'));

CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.petty_cash_floats
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

-- ----------------------------------------------------------------
-- 7. Storage bucket for expense receipts
-- ----------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'expense-receipts',
  'expense-receipts',
  false,
  5242880,
  ARRAY['image/jpeg','image/png','application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- Allow authenticated users to upload and read their receipts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'auth_upload_receipts'
  ) THEN
    CREATE POLICY "auth_upload_receipts" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'expense-receipts');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'auth_read_receipts'
  ) THEN
    CREATE POLICY "auth_read_receipts" ON storage.objects
      FOR SELECT TO authenticated
      USING (bucket_id = 'expense-receipts');
  END IF;
END $$;

-- ----------------------------------------------------------------
-- 8. run_payroll() — rewritten with deduction calculation
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_payroll(
  month_label text,
  run_by_id   uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_run_id            uuid;
  v_payroll_acct_id   uuid;
  v_wages_acct_id     uuid;
  v_total_usd         numeric := 0;
  v_total_ssp         numeric := 0;
  v_emp               public.employees%ROWTYPE;
  v_gross_usd         numeric;
  v_gross_ssp         numeric;
  v_tax_ded_usd       numeric;
  v_tax_ded_ssp       numeric;
  v_other_ded_usd     numeric;
  v_other_ded_ssp     numeric;
  v_net_usd           numeric;
  v_net_ssp           numeric;
  v_je_id             uuid;
  v_role              app_role;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT id INTO v_payroll_acct_id FROM public.accounts WHERE name = 'Payroll Account' AND is_system = true LIMIT 1;
  SELECT id INTO v_wages_acct_id   FROM public.accounts WHERE name = 'Wages & Salaries'  AND is_system = true LIMIT 1;

  IF v_payroll_acct_id IS NULL THEN
    RAISE EXCEPTION 'System account "Payroll Account" not found';
  END IF;

  INSERT INTO public.payroll_runs (month_label, status, run_by, total_amount_usd, total_amount_ssp)
  VALUES (month_label, 'draft', run_by_id, 0, 0)
  RETURNING id INTO v_run_id;

  FOR v_emp IN SELECT * FROM public.employees WHERE is_active = true LOOP
    -- Gross
    v_gross_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_gross_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;

    -- Tax deduction
    v_tax_ded_usd := ROUND(v_gross_usd * COALESCE(v_emp.tax_percentage, 0) / 100.0, 2);
    v_tax_ded_ssp := ROUND(v_gross_ssp * COALESCE(v_emp.tax_percentage, 0) / 100.0, 2);

    -- Other fixed deduction
    v_other_ded_usd := CASE WHEN v_emp.currency = 'USD' THEN COALESCE(v_emp.other_deductions, 0) ELSE 0 END;
    v_other_ded_ssp := CASE WHEN v_emp.currency = 'SSP' THEN COALESCE(v_emp.other_deductions, 0) ELSE 0 END;

    -- Net
    v_net_usd := v_gross_usd - v_tax_ded_usd - v_other_ded_usd;
    v_net_ssp := v_gross_ssp - v_tax_ded_ssp - v_other_ded_ssp;

    INSERT INTO public.payroll_run_items (
      payroll_run_id, employee_id,
      salary_usd, salary_ssp,
      gross_pay_usd, gross_pay_ssp,
      tax_deduction, other_deduction,
      deductions,
      net_pay_usd, net_pay_ssp,
      currency, payment_method
    ) VALUES (
      v_run_id, v_emp.id,
      v_emp.salary_usd, v_emp.salary_ssp,
      v_gross_usd, v_gross_ssp,
      v_tax_ded_usd + v_tax_ded_ssp, v_other_ded_usd + v_other_ded_ssp,
      (v_tax_ded_usd + v_tax_ded_ssp) + (v_other_ded_usd + v_other_ded_ssp),
      v_net_usd, v_net_ssp,
      v_emp.currency, 'cash'
    );

    v_total_usd := v_total_usd + v_net_usd;
    v_total_ssp := v_total_ssp + v_net_ssp;
  END LOOP;

  UPDATE public.payroll_runs
    SET total_amount_usd = v_total_usd, total_amount_ssp = v_total_ssp
   WHERE id = v_run_id;

  IF v_total_usd > 0 THEN
    UPDATE public.accounts SET balance = balance - v_total_usd WHERE id = v_payroll_acct_id;
    UPDATE public.accounts SET balance = balance + v_total_usd WHERE id = v_wages_acct_id;

    INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
      VALUES (CURRENT_DATE, 'Payroll run: ' || month_label, 'payroll', v_run_id, auth.uid())
      RETURNING id INTO v_je_id;

    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_wages_acct_id, v_total_usd, 0, 'Wages & Salaries — ' || month_label, 'USD');

    INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
      VALUES (v_je_id, v_payroll_acct_id, 0, v_total_usd, 'Payroll account — ' || month_label, 'USD');
  END IF;

  RETURN v_run_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.run_payroll(text,uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.run_payroll(text,uuid) TO authenticated;
