-- Link due_collections to invoice customers for WM / invoice reconciliation
ALTER TABLE public.due_collections
  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.due_collections.customer_id IS
  'When set, ties this field collection to the invoice customer for open-balance reconciliation.';

CREATE INDEX IF NOT EXISTS idx_due_collections_customer_id
  ON public.due_collections(customer_id)
  WHERE customer_id IS NOT NULL AND deleted_at IS NULL;
