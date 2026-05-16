-- Supabase Database Linter 0010_security_definer_view:
-- v_invoice_aging must use the querying user's privileges and RLS (security invoker),
-- not the view owner's (security definer).

CREATE OR REPLACE VIEW public.v_invoice_aging
WITH (security_invoker = true)
AS
SELECT
  i.id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.total_amount,
  i.total_paid,
  COALESCE(i.total_amount - i.total_paid, 0) AS balance_due,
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
  c.name          AS customer_name,
  c.id            AS customer_id,
  c.customer_type,
  c.contact_number,
  (CURRENT_DATE - i.invoice_date) AS days_outstanding,
  CASE
    WHEN i.payment_status IN ('paid','written_off')       THEN i.payment_status
    WHEN (CURRENT_DATE - i.invoice_date) <= 0             THEN 'current'
    WHEN (CURRENT_DATE - i.invoice_date) <= 30            THEN '1-30 days'
    WHEN (CURRENT_DATE - i.invoice_date) <= 60            THEN '31-60 days'
    WHEN (CURRENT_DATE - i.invoice_date) <= 90            THEN '61-90 days'
    ELSE '90+ days'
  END AS aging_bucket
FROM public.invoices i
JOIN public.customers c ON c.id = i.customer_id
WHERE c.is_active = true
  AND i.deleted_at IS NULL;

COMMENT ON VIEW public.v_invoice_aging IS
  'Invoice aging for UI; security_invoker so RLS on invoices/customers applies per caller.';

GRANT SELECT ON public.v_invoice_aging TO authenticated;
