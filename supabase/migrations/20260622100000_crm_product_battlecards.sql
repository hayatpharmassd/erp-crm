-- CRM Marketing Battlecards — Communication & Influence / PM Bible field strips.
-- One row per LTR product (public.products); CRM roles read when SKU is active & exclusive.

CREATE TABLE IF NOT EXISTS public.crm_product_battlecards (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id             uuid NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
  hook_text              text,
  problem_statement      text,
  solution_pitch         text,
  clinical_proof_points  jsonb NOT NULL DEFAULT '[]'::jsonb,
  objection_responses    jsonb NOT NULL DEFAULT '{}'::jsonb,
  competitor_weaknesses  text,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_product_battlecards_clinical_is_array
    CHECK (jsonb_typeof(clinical_proof_points) = 'array'),
  CONSTRAINT crm_product_battlecards_objections_is_object
    CHECK (jsonb_typeof(objection_responses) = 'object')
);

COMMENT ON TABLE public.crm_product_battlecards IS
  'Marketing battlecard — hook, pitch, clinical bullets (JSON array), objection map (JSON object keyed by objection code), competitor weaknesses.';
COMMENT ON COLUMN public.crm_product_battlecards.clinical_proof_points IS
  'JSON array of strings or { "title": "...", "point": "..." } objects for high-contrast detail screens.';
COMMENT ON COLUMN public.crm_product_battlecards.objection_responses IS
  'JSON object keys align with OBJECTION_TYPES: price, availability, efficacy, side_effects, competitor_preference, other.';

CREATE INDEX IF NOT EXISTS idx_crm_product_battlecards_product ON public.crm_product_battlecards (product_id);

DROP TRIGGER IF EXISTS trg_crm_product_battlecards_updated ON public.crm_product_battlecards;
CREATE TRIGGER trg_crm_product_battlecards_updated
  BEFORE UPDATE ON public.crm_product_battlecards
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.crm_product_battlecards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_product_battlecards_select_crm ON public.crm_product_battlecards;
CREATE POLICY crm_product_battlecards_select_crm ON public.crm_product_battlecards
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = crm_product_battlecards.product_id
        AND p.deleted_at IS NULL
        AND p.is_active = true
        AND p.is_ltr_exclusive = true
        AND private.can_access_hife_crm()
    )
    OR public.get_app_role() IN ('admin', 'ceo')
  );

DROP POLICY IF EXISTS crm_product_battlecards_write_admin ON public.crm_product_battlecards;
CREATE POLICY crm_product_battlecards_write_admin ON public.crm_product_battlecards
  FOR ALL TO authenticated
  USING (public.get_app_role() IN ('admin', 'ceo'))
  WITH CHECK (public.get_app_role() IN ('admin', 'ceo'));
