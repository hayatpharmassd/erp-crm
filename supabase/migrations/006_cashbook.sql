-- =============================================================
-- Migration: 006_cashbook.sql
-- Purpose:   Cashbook ledger table, balance function,
--            monthly reconciliation view, RLS, audit trigger.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. cashbook_entries
-- ----------------------------------------------------------------
CREATE TABLE public.cashbook_entries (
  id              uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_type     text    NOT NULL CHECK (ledger_type IN ('cash_usd', 'cash_ssp', 'due_usd', 'due_ssp')),
  date            date    NOT NULL,
  description     text    NOT NULL,
  amount_in       numeric NOT NULL DEFAULT 0,
  amount_out      numeric NOT NULL DEFAULT 0,
  balance         numeric NOT NULL DEFAULT 0,
  forex_rate_used numeric,
  usd_equivalent  numeric,
  source          text    DEFAULT 'manual' CHECK (source IN ('manual', 'expense', 'collection', 'transfer', 'payroll')),
  source_id       uuid,
  created_by      uuid    REFERENCES public.profiles(id),
  created_at      timestamptz DEFAULT now()
);

ALTER TABLE public.cashbook_entries ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 2. Running balance calculation function
--    SECURITY DEFINER so auto-writes from other triggers can
--    compute the correct balance regardless of caller's RLS.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_next_ledger_balance(
  p_ledger_type text,
  p_date        date,
  p_amount_in   numeric,
  p_amount_out  numeric
) RETURNS numeric
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_last_balance numeric := 0;
BEGIN
  SELECT balance INTO v_last_balance
  FROM cashbook_entries
  WHERE ledger_type = p_ledger_type
    AND date <= p_date
  ORDER BY date DESC, created_at DESC
  LIMIT 1;

  RETURN COALESCE(v_last_balance, 0) + p_amount_in - p_amount_out;
END;
$$;

-- ----------------------------------------------------------------
-- 3. Monthly reconciliation view
--    security_invoker = true so queries respect the caller's RLS
--    on cashbook_entries (PG 15+, supported on Supabase).
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_monthly_reconciliation
WITH (security_invoker = true)
AS
SELECT
  to_char(date, 'YYYY-MM')                                                                AS month,
  SUM(CASE WHEN ledger_type = 'cash_usd' THEN amount_in  ELSE 0 END)                    AS total_usd_received,
  SUM(CASE WHEN ledger_type = 'cash_usd' THEN amount_out ELSE 0 END)                    AS total_usd_paid_out,
  SUM(CASE WHEN ledger_type = 'cash_ssp' THEN amount_in  ELSE 0 END)                    AS total_ssp_received,
  SUM(CASE WHEN ledger_type = 'cash_ssp' THEN amount_out ELSE 0 END)                    AS total_ssp_paid_out,
  SUM(CASE WHEN ledger_type = 'cash_ssp' AND usd_equivalent IS NOT NULL
           THEN usd_equivalent ELSE 0 END)                                               AS ssp_converted_to_usd,
  SUM(CASE WHEN ledger_type = 'cash_usd' THEN amount_in  ELSE 0 END)
  - SUM(CASE WHEN ledger_type = 'cash_ssp' AND usd_equivalent IS NOT NULL
             THEN usd_equivalent ELSE 0 END)                                             AS variance
FROM public.cashbook_entries
GROUP BY to_char(date, 'YYYY-MM')
ORDER BY month DESC;

-- ----------------------------------------------------------------
-- 4. RLS policies for cashbook_entries
-- ----------------------------------------------------------------
CREATE POLICY "admin_all" ON public.cashbook_entries
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.cashbook_entries
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN (
    'accountant', 'auditor', 'accounting_assistant',
    'cashier', 'wholesale_manager', 'operations_manager'
  ));

CREATE POLICY "write_roles_insert" ON public.cashbook_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN (
    'cashier', 'accounting_assistant', 'wholesale_manager'
  ));

CREATE POLICY "write_roles_update" ON public.cashbook_entries
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() IN ('cashier', 'accounting_assistant'))
  WITH CHECK (public.get_app_role() IN ('cashier', 'accounting_assistant'));

-- ----------------------------------------------------------------
-- 5. Audit trigger
-- ----------------------------------------------------------------
CREATE TRIGGER audit
  AFTER INSERT OR UPDATE OR DELETE ON public.cashbook_entries
  FOR EACH ROW EXECUTE FUNCTION private.audit_trigger();

-- ----------------------------------------------------------------
-- 6. Realtime
-- ----------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE public.cashbook_entries;
