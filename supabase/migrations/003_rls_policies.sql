-- =============================================================
-- Migration: 003_rls_policies.sql
-- Purpose:   Row-level security policies for all tables.
--
-- Role matrix (all checks use public.get_app_role()):
--   admin              → ALL on every table
--   accountant/auditor → SELECT on every table
--   accounting_asst    → SELECT+INSERT+UPDATE on daily_collections,
--                        due_collections, transfers, expenses,
--                        receivables, payables, payroll_runs,
--                        payroll_run_items; SELECT elsewhere
--   wholesale_manager  → SELECT+INSERT+UPDATE on daily_collections,
--                        due_collections; SELECT on accounts,
--                        forex_rates, receivables; SELECT elsewhere
--   operations_manager → SELECT+INSERT on forex_rates;
--                        SELECT+INSERT+UPDATE on assets;
--                        SELECT on everything else
--   all authenticated  → SELECT own profile row
-- =============================================================

-- ----------------------------------------------------------------
-- Helper: reusable inline macros via inline comments
-- All policies call public.get_app_role() — never raw JWT reads.
-- ----------------------------------------------------------------

-- ================================================================
-- profiles
-- ================================================================
CREATE POLICY "admin_all" ON public.profiles
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "select_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY "read_roles_select" ON public.profiles
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

-- ================================================================
-- forex_rates
-- ================================================================
CREATE POLICY "admin_all" ON public.forex_rates
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "ops_manager_select_insert" ON public.forex_rates
  FOR SELECT TO authenticated
  USING (public.get_app_role() = 'operations_manager');

CREATE POLICY "ops_manager_insert" ON public.forex_rates
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'operations_manager');

CREATE POLICY "read_roles_select" ON public.forex_rates
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant', 'wholesale_manager'));

-- ================================================================
-- daily_collections
-- ================================================================
CREATE POLICY "admin_all" ON public.daily_collections
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "write_roles_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

CREATE POLICY "write_roles_insert" ON public.daily_collections
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN ('accounting_assistant', 'wholesale_manager'));

CREATE POLICY "write_roles_update" ON public.daily_collections
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() IN ('accounting_assistant', 'wholesale_manager'))
  WITH CHECK (public.get_app_role() IN ('accounting_assistant', 'wholesale_manager'));

-- ================================================================
-- due_collections
-- ================================================================
CREATE POLICY "admin_all" ON public.due_collections
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

CREATE POLICY "write_roles_insert" ON public.due_collections
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() IN ('accounting_assistant', 'wholesale_manager'));

CREATE POLICY "write_roles_update" ON public.due_collections
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() IN ('accounting_assistant', 'wholesale_manager'))
  WITH CHECK (public.get_app_role() IN ('accounting_assistant', 'wholesale_manager'));

-- ================================================================
-- accounts
-- ================================================================
CREATE POLICY "admin_all" ON public.accounts
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.accounts
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

-- ================================================================
-- transfers
-- ================================================================
CREATE POLICY "admin_all" ON public.transfers
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.transfers
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

CREATE POLICY "asst_insert" ON public.transfers
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "asst_update" ON public.transfers
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ================================================================
-- audit_log  (append-only for non-admins — written by trigger)
-- ================================================================
CREATE POLICY "admin_all" ON public.audit_log
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.audit_log
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'operations_manager'));

-- ================================================================
-- system_settings
-- ================================================================
CREATE POLICY "admin_all" ON public.system_settings
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "authenticated_select" ON public.system_settings
  FOR SELECT TO authenticated
  USING (true);

-- ================================================================
-- receivables
-- ================================================================
CREATE POLICY "admin_all" ON public.receivables
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.receivables
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

CREATE POLICY "asst_insert" ON public.receivables
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "asst_update" ON public.receivables
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ================================================================
-- payables
-- ================================================================
CREATE POLICY "admin_all" ON public.payables
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.payables
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'operations_manager'));

CREATE POLICY "asst_insert" ON public.payables
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "asst_update" ON public.payables
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ================================================================
-- expenses
-- ================================================================
CREATE POLICY "admin_all" ON public.expenses
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.expenses
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'operations_manager'));

CREATE POLICY "asst_insert" ON public.expenses
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "asst_update" ON public.expenses
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ================================================================
-- employees
-- ================================================================
CREATE POLICY "admin_all" ON public.employees
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.employees
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'operations_manager'));

-- ================================================================
-- payroll_runs
-- ================================================================
CREATE POLICY "admin_all" ON public.payroll_runs
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.payroll_runs
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant'));

CREATE POLICY "asst_insert" ON public.payroll_runs
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "asst_update" ON public.payroll_runs
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ================================================================
-- payroll_run_items
-- ================================================================
CREATE POLICY "admin_all" ON public.payroll_run_items
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.payroll_run_items
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant'));

CREATE POLICY "asst_insert" ON public.payroll_run_items
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

CREATE POLICY "asst_update" ON public.payroll_run_items
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'accounting_assistant')
  WITH CHECK (public.get_app_role() = 'accounting_assistant');

-- ================================================================
-- assets
-- ================================================================
CREATE POLICY "admin_all" ON public.assets
  FOR ALL TO authenticated
  USING      (public.get_app_role() = 'admin')
  WITH CHECK (public.get_app_role() = 'admin');

CREATE POLICY "read_roles_select" ON public.assets
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('accountant', 'auditor', 'accounting_assistant',
                                    'wholesale_manager', 'operations_manager'));

CREATE POLICY "ops_insert" ON public.assets
  FOR INSERT TO authenticated
  WITH CHECK (public.get_app_role() = 'operations_manager');

CREATE POLICY "ops_update" ON public.assets
  FOR UPDATE TO authenticated
  USING      (public.get_app_role() = 'operations_manager')
  WITH CHECK (public.get_app_role() = 'operations_manager');
