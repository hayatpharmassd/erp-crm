-- =============================================================
-- Migration: 020_pos_rls.sql
-- Purpose:   Fix v_invoice_aging to include all payment statuses.
--            Add SELECT-only RLS for pos_attendant and cashier.
-- =============================================================

-- 1. Recreate v_invoice_aging without the paid/written_off exclusion
--    so the status filter on the Invoices page returns results.
DROP VIEW IF EXISTS public.v_invoice_aging;

CREATE VIEW public.v_invoice_aging
WITH (security_invoker = true)
AS
SELECT
  i.id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.total_amount,
  i.total_paid,
  COALESCE(i.total_amount - i.total_paid, 0)  AS balance_due,
  i.currency,
  i.payment_status,
  i.location,
  i.sell_note,
  i.staff_note,
  i.source,
  i.erp_invoice_id,
  i.created_by,
  i.created_at,
  i.updated_at,
  c.name            AS customer_name,
  c.id              AS customer_id,
  c.customer_type,
  c.contact_number,
  (CURRENT_DATE - i.invoice_date::date)        AS days_outstanding,
  CASE
    WHEN i.payment_status IN ('paid', 'written_off')   THEN i.payment_status
    WHEN (CURRENT_DATE - i.invoice_date::date) <= 0    THEN 'current'
    WHEN (CURRENT_DATE - i.invoice_date::date) <= 30   THEN '1-30 days'
    WHEN (CURRENT_DATE - i.invoice_date::date) <= 60   THEN '31-60 days'
    WHEN (CURRENT_DATE - i.invoice_date::date) <= 90   THEN '61-90 days'
    ELSE '90+ days'
  END AS aging_bucket
FROM   public.invoices  i
JOIN   public.customers c ON c.id = i.customer_id
WHERE  c.is_active = true;

GRANT SELECT ON public.v_invoice_aging TO authenticated;

-- 2. RLS: pos_attendant and cashier can SELECT daily_collections
CREATE POLICY "pos_cashier_select" ON public.daily_collections
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('pos_attendant', 'cashier'));

-- 3. RLS: pos_attendant and cashier can SELECT due_collections
CREATE POLICY "pos_cashier_select" ON public.due_collections
  FOR SELECT TO authenticated
  USING (public.get_app_role() IN ('pos_attendant', 'cashier'));

-- 4. RLS: cashier can SELECT cashbook_entries (for their own ledger view on dashboard)
CREATE POLICY "cashier_select" ON public.cashbook_entries
  FOR SELECT TO authenticated
  USING (public.get_app_role() = 'cashier');
