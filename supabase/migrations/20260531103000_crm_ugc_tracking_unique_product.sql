-- Allow multiple seeding agreements per partner/pharmacy when they reference different LTR SKUs
-- (same seeding_category previously collided under the category-only unique index).

DROP INDEX IF EXISTS public.crm_pharmacy_ugc_partner_pharmacy_category_idx;

CREATE UNIQUE INDEX IF NOT EXISTS crm_pharmacy_ugc_partner_pharm_product_idx
  ON public.crm_pharmacy_ugc_tracking (partner_id, pharmacy_customer_id, product_id)
  WHERE product_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS crm_pharmacy_ugc_partner_pharm_category_legacy_idx
  ON public.crm_pharmacy_ugc_tracking (partner_id, pharmacy_customer_id, product_category)
  WHERE product_id IS NULL;
