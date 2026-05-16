-- =============================================================
-- Migration: 015_accounts_active.sql
-- Purpose:   Add is_active to accounts; add reporting views
--            v_pl_detail and v_cash_flow for frontend reports.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. is_active column on accounts
-- ----------------------------------------------------------------
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- ----------------------------------------------------------------
-- 2. v_pl_detail — P&L breakdown by account per month
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_pl_detail
  WITH (security_invoker = true)
AS
SELECT
  to_char(je.transaction_date, 'YYYY-MM') AS month,
  a.id                                    AS account_id,
  a.name                                  AS account_name,
  a.type                                  AS account_type,
  a.currency,
  COALESCE(SUM(jl.debit),  0)            AS total_debits,
  COALESCE(SUM(jl.credit), 0)            AS total_credits
FROM public.journal_entries je
JOIN public.journal_lines  jl ON jl.journal_entry_id = je.id
JOIN public.accounts        a  ON a.id = jl.account_id
WHERE a.type IN ('revenue', 'expense')
GROUP BY
  to_char(je.transaction_date, 'YYYY-MM'),
  a.id, a.name, a.type, a.currency
ORDER BY month DESC, a.type, a.name;

GRANT SELECT ON public.v_pl_detail TO authenticated;

-- ----------------------------------------------------------------
-- 3. v_cash_flow — net cash movement per source_type per month,
--    restricted to Cash (USD) and Cash (SSP) account lines.
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_cash_flow
  WITH (security_invoker = true)
AS
SELECT
  to_char(je.transaction_date, 'YYYY-MM') AS month,
  je.source_type,
  a.name                                  AS account_name,
  a.currency,
  COALESCE(SUM(jl.debit),  0)            AS total_in,
  COALESCE(SUM(jl.credit), 0)            AS total_out,
  COALESCE(SUM(jl.debit),  0) -
  COALESCE(SUM(jl.credit), 0)            AS net
FROM public.journal_entries je
JOIN public.journal_lines  jl ON jl.journal_entry_id = je.id
JOIN public.accounts        a  ON a.id = jl.account_id
WHERE a.name IN ('Cash (USD)', 'Cash (SSP)')
GROUP BY
  to_char(je.transaction_date, 'YYYY-MM'),
  je.source_type, a.id, a.name, a.currency
ORDER BY month DESC, je.source_type;

GRANT SELECT ON public.v_cash_flow TO authenticated;

-- ----------------------------------------------------------------
-- 4. v_bank_journal — all journal_lines touching Bank Account (USD),
--    with entry description and date, for bank reconciliation.
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_bank_journal
  WITH (security_invoker = true)
AS
SELECT
  jl.id,
  jl.journal_entry_id,
  je.transaction_date,
  je.description,
  je.source_type,
  jl.debit,
  jl.credit,
  jl.currency
FROM public.journal_lines  jl
JOIN public.journal_entries je ON je.id = jl.journal_entry_id
JOIN public.accounts         a ON a.id  = jl.account_id
WHERE a.name = 'Bank Account (USD)' AND a.is_system = true
ORDER BY je.transaction_date DESC, jl.id;

GRANT SELECT ON public.v_bank_journal TO authenticated;
