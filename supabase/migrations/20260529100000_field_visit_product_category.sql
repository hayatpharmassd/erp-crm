-- Universal field visit template: product/category axis (inventory-agnostic).
ALTER TABLE public.crm_field_visits
  ADD COLUMN IF NOT EXISTS product_category text NOT NULL DEFAULT 'general_health'
    CHECK (product_category IN (
      'pharmaceuticals',
      'nutraceuticals',
      'cosmetics_skincare',
      'general_health'
    ));

COMMENT ON COLUMN public.crm_field_visits.product_category IS
  'Pivot for interview questions: pharma (prescriber/regulatory), nutraceuticals (lifestyle/claims), cosmetics, general health.';

CREATE INDEX IF NOT EXISTS idx_crm_field_visits_product_category
  ON public.crm_field_visits (product_category, visited_at DESC);

-- Include category in CRM mirror for retailer visits
CREATE OR REPLACE FUNCTION public.sync_retailer_field_visit_to_customer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_patch jsonb;
BEGIN
  IF NEW.visit_type <> 'retailer' OR NEW.customer_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_patch := jsonb_build_object(
    'field_visit_retailer', jsonb_build_object(
      'visit_id', NEW.id,
      'visited_at', NEW.visited_at,
      'product_category', NEW.product_category,
      'margin_expectation_pct', NEW.retailer_margin_expectation_pct,
      'margin_expectation_notes', NEW.retailer_margin_expectation_notes,
      'preferred_price_range', NEW.retailer_preferred_price_range,
      'commercial_terms_notes', NEW.retailer_commercial_terms_notes,
      'supplier_pain', jsonb_build_object(
        'delivery', NEW.retailer_supplier_pain_delivery,
        'stockouts', NEW.retailer_supplier_pain_stockouts,
        'payment_terms', NEW.retailer_supplier_pain_payment_terms,
        'support', NEW.retailer_supplier_pain_support,
        'other', NEW.retailer_supplier_pain_other
      ),
      'interviewer_takeaway', NEW.interviewer_takeaway
    )
  );

  UPDATE public.customers SET
    penetration_checklist = COALESCE(penetration_checklist, '{}'::jsonb) || v_patch,
    penetration_research_notes = COALESCE(NULLIF(trim(NEW.interviewer_takeaway), ''), penetration_research_notes),
    updated_at = now()
  WHERE id = NEW.customer_id
    AND deleted_at IS NULL;

  RETURN NEW;
END;
$$;
