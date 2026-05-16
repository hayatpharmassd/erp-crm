-- Allow finance / exec roles that already pass hasMinRole(..., 'operations_manager')
-- in the UI to INSERT daily forex rates (RLS previously only allowed admin + ops_manager).

CREATE POLICY "forex_rates_insert_finance_roles" ON public.forex_rates
  FOR INSERT TO authenticated
  WITH CHECK (
    public.get_app_role() IN (
      'ceo',
      'accountant',
      'auditor',
      'accounting_assistant'
    )
  );
