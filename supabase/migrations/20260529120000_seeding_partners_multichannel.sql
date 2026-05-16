-- Multi-channel product seeding: influencers → seeding partners, category & commercial terms.

-- ---------------------------------------------------------------------------
-- 1. Rename influencers → seeding partners + partner-type fields
-- ---------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.crm_influencers RENAME TO crm_seeding_partners;

ALTER TABLE public.crm_seeding_partners
  ADD COLUMN IF NOT EXISTS partner_type text NOT NULL DEFAULT 'influencer_social',
  ADD COLUMN IF NOT EXISTS specialty text,
  ADD COLUMN IF NOT EXISTS clinic_name text,
  ADD COLUMN IF NOT EXISTS organization_name text;

UPDATE public.crm_seeding_partners
SET partner_type = 'influencer_social'
WHERE partner_type IS NULL OR partner_type = '';

ALTER TABLE public.crm_seeding_partners
  DROP CONSTRAINT IF EXISTS crm_seeding_partners_partner_type_check;

ALTER TABLE public.crm_seeding_partners
  ADD CONSTRAINT crm_seeding_partners_partner_type_check
  CHECK (partner_type IN (
    'influencer_social',
    'medical_professional',
    'pharmacy_partner',
    'community_leader'
  ));

COMMENT ON TABLE public.crm_seeding_partners IS
  'Promotion / seeding partners — influencers, HCPs, pharmacies, community leaders (multi-channel).';

-- ---------------------------------------------------------------------------
-- 2. Tracking: partner_id, product category, margin & launch support (§ Retailer guide)
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_pharmacy_ugc_tracking
  RENAME COLUMN influencer_id TO partner_id;

ALTER TABLE public.crm_pharmacy_ugc_tracking
  ADD COLUMN IF NOT EXISTS product_category text NOT NULL DEFAULT 'cosmetics_skincare',
  ADD COLUMN IF NOT EXISTS expected_margin_pct numeric(6, 2),
  ADD COLUMN IF NOT EXISTS expected_margin_notes text,
  ADD COLUMN IF NOT EXISTS launch_support_notes text;

ALTER TABLE public.crm_pharmacy_ugc_tracking
  DROP CONSTRAINT IF EXISTS crm_pharmacy_ugc_tracking_product_category_check;

ALTER TABLE public.crm_pharmacy_ugc_tracking
  ADD CONSTRAINT crm_pharmacy_ugc_tracking_product_category_check
  CHECK (product_category IN ('pharmaceuticals', 'nutraceuticals', 'cosmetics_skincare'));

DROP INDEX IF EXISTS public.crm_pharmacy_ugc_influencer_pharmacy_idx;

CREATE UNIQUE INDEX IF NOT EXISTS crm_pharmacy_ugc_partner_pharmacy_category_idx
  ON public.crm_pharmacy_ugc_tracking (partner_id, pharmacy_customer_id, product_category);

-- Re-point FK to renamed table
ALTER TABLE public.crm_pharmacy_ugc_tracking
  DROP CONSTRAINT IF EXISTS crm_pharmacy_ugc_tracking_influencer_id_fkey;

ALTER TABLE public.crm_pharmacy_ugc_tracking
  DROP CONSTRAINT IF EXISTS crm_pharmacy_ugc_tracking_partner_id_fkey;

ALTER TABLE public.crm_pharmacy_ugc_tracking
  ADD CONSTRAINT crm_pharmacy_ugc_tracking_partner_id_fkey
  FOREIGN KEY (partner_id) REFERENCES public.crm_seeding_partners(id) ON DELETE CASCADE;

-- ---------------------------------------------------------------------------
-- 3. Triggers & RLS (rename targets)
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_crm_inf_updated ON public.crm_seeding_partners;
CREATE TRIGGER trg_crm_seeding_partner_updated
  BEFORE UPDATE ON public.crm_seeding_partners
  FOR EACH ROW EXECUTE FUNCTION public.touch_crm_ugc_row();

DROP POLICY IF EXISTS "crm_influencers_hife" ON public.crm_seeding_partners;
DROP POLICY IF EXISTS "crm_seeding_partners_hife" ON public.crm_seeding_partners;
CREATE POLICY "crm_seeding_partners_hife" ON public.crm_seeding_partners
  FOR ALL TO authenticated
  USING (private.can_access_hife_crm())
  WITH CHECK (private.can_access_hife_crm());

COMMENT ON COLUMN public.crm_pharmacy_ugc_tracking.expected_margin_pct IS
  'Retailer guide §C — agreed margin % for seeded SKU shelf space.';
COMMENT ON COLUMN public.crm_pharmacy_ugc_tracking.launch_support_notes IS
  'Retailer guide §F — launch support (samples, POS, promos) in seeding agreement.';
