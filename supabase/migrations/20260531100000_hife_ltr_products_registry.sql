-- HIFE LTR product registry: separates Exclusive LTR SKUs from wholesale catalog rows.
-- CRM field roles only SELECT rows where is_ltr_exclusive (via RLS); admin/CEO manage full catalog.

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_name text NOT NULL,
  generic_name text,
  is_ltr_exclusive boolean NOT NULL DEFAULT false,
  target_retail_price numeric(14, 4),
  min_wholesale_price numeric(14, 4),
  seeding_category text
    CHECK (
      seeding_category IS NULL
      OR seeding_category IN ('pharmaceuticals', 'nutraceuticals', 'cosmetics_skincare')
    ),
  is_active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.products IS
  'Product registry — LTR-exclusive promoted brands vs wholesale catalog (no ERP batch/expiry sync in CRM).';
COMMENT ON COLUMN public.products.is_ltr_exclusive IS
  'TRUE = Exclusive Local Technical Representative promoted SKU — only these appear in HIFE CRM pickers for MR/SR.';
COMMENT ON COLUMN public.products.target_retail_price IS
  'CRM reference shelf price guide — independent of daily wholesale ERP pricing.';
COMMENT ON COLUMN public.products.min_wholesale_price IS
  'CRM reference wholesale floor — independent of live inventory pricing.';
COMMENT ON COLUMN public.products.generic_name IS
  'INN / chemical name — UI shows secondary to brand_name for LTR surfaces.';
COMMENT ON COLUMN public.products.seeding_category IS
  'Aligns seeding tracker channel taxonomy when linked from crm_pharmacy_ugc_tracking.product_id.';

CREATE INDEX IF NOT EXISTS idx_products_ltr_active
  ON public.products (is_ltr_exclusive, is_active)
  WHERE deleted_at IS NULL AND is_ltr_exclusive = true;

DROP TRIGGER IF EXISTS trg_products_updated ON public.products;
CREATE TRIGGER trg_products_updated
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- CRM roles: read-only LTR catalog for active SKUs (promoted brands only).
DROP POLICY IF EXISTS "products_select_hife_ltr" ON public.products;
CREATE POLICY "products_select_hife_ltr" ON public.products
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND is_active = true
    AND is_ltr_exclusive = true
    AND private.can_access_hife_crm()
    AND NOT (public.get_app_role() IN ('admin', 'ceo'))
  );

-- Admin / CEO: full catalog access (insert wholesale rows with is_ltr_exclusive false).
DROP POLICY IF EXISTS "products_admin_ceo_all" ON public.products;
CREATE POLICY "products_admin_ceo_all" ON public.products
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'))
  WITH CHECK (public.get_app_role() IN ('admin', 'ceo'));

ALTER TABLE public.crm_commitments
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.crm_commitments.product_id IS
  'FK to promoted LTR product — product_name remains denormalized for SR notifications.';

ALTER TABLE public.crm_pharmacy_ugc_tracking
  ADD COLUMN IF NOT EXISTS product_id uuid REFERENCES public.products(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.crm_pharmacy_ugc_tracking.product_id IS
  'LTR registry SKU — seeding UI requires this for new agreements; product_category legacy retained.';
