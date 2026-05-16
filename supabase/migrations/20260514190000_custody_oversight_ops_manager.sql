-- Allow operations managers to read custody balances and submissions for oversight
-- (aligned with Cash Custody nav + CustodyOversightPanel for exec-style roles).

DROP POLICY IF EXISTS "own_balance_select" ON public.custody_balances;
CREATE POLICY "own_balance_select" ON public.custody_balances
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.get_app_role() IN (
      'accounting_assistant',
      'accountant',
      'auditor',
      'ceo',
      'admin',
      'operations_manager'
    )
  );

DROP POLICY IF EXISTS "aa_select_all" ON public.custody_submissions;
CREATE POLICY "aa_select_all" ON public.custody_submissions
  FOR SELECT TO authenticated
  USING (
    public.get_app_role() IN (
      'accounting_assistant',
      'accountant',
      'auditor',
      'ceo',
      'operations_manager'
    )
  );
