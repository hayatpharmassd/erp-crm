-- Add UPDATE policy to forex_rates for all roles that can INSERT, so upsert works
-- when today's rate already exists (INSERT ... ON CONFLICT → UPDATE path was blocked).
-- Note: 'ceo' was added to app_role enum via out-of-band ALTER TYPE (see 012_corrections.sql).

CREATE POLICY "forex_rates_update_finance" ON public.forex_rates
  FOR UPDATE TO authenticated
  USING (
    public.get_app_role()::text IN (
      'admin', 'operations_manager', 'ceo', 'accountant', 'auditor', 'accounting_assistant'
    )
  )
  WITH CHECK (
    public.get_app_role()::text IN (
      'admin', 'operations_manager', 'ceo', 'accountant', 'auditor', 'accounting_assistant'
    )
  );
