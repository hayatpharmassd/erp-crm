-- HIFE field intelligence — structured visits per HIFE_Market_Research.txt (sections A–F).
-- Retailer: margin expectations & supplier pain points as dedicated columns (not free text only).

CREATE TABLE IF NOT EXISTS public.crm_field_visits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_type      text NOT NULL
    CHECK (visit_type IN ('customer', 'retailer', 'distributor', 'competitor')),
  visited_at      date NOT NULL DEFAULT CURRENT_DATE,
  location        text,

  customer_id     uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  participant_label text,
  competitor_brand  text,
  competitor_product text,

  section_a       jsonb NOT NULL DEFAULT '{}'::jsonb,
  section_b       jsonb NOT NULL DEFAULT '{}'::jsonb,
  section_c       jsonb NOT NULL DEFAULT '{}'::jsonb,
  section_d       jsonb NOT NULL DEFAULT '{}'::jsonb,
  section_e       jsonb NOT NULL DEFAULT '{}'::jsonb,
  section_f       jsonb NOT NULL DEFAULT '{}'::jsonb,

  -- Retailer note template: pricing & margin expectations (Section C commercial)
  retailer_margin_expectation_pct numeric(6, 2),
  retailer_margin_expectation_notes text,
  retailer_preferred_price_range text,
  retailer_commercial_terms_notes text,

  -- Retailer note template: supplier pain points (Section D)
  retailer_supplier_pain_delivery text,
  retailer_supplier_pain_stockouts text,
  retailer_supplier_pain_payment_terms text,
  retailer_supplier_pain_support text,
  retailer_supplier_pain_other text,

  strongest_quote text,
  interviewer_takeaway text,

  created_by      uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_crm_field_visits_type_date
  ON public.crm_field_visits (visit_type, visited_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_field_visits_customer
  ON public.crm_field_visits (customer_id)
  WHERE customer_id IS NOT NULL;

COMMENT ON TABLE public.crm_field_visits IS
  'Structured field interviews per HIFE_Market_Research.txt (Customer, Retailer, Distributor, Competitor).';

COMMENT ON COLUMN public.crm_field_visits.section_a IS 'Section A — warm-up / background (JSON keys per visit_type).';
COMMENT ON COLUMN public.crm_field_visits.retailer_margin_expectation_pct IS
  'Retailer guide Section C — expected margin % for skincare shelf space.';
COMMENT ON COLUMN public.crm_field_visits.retailer_supplier_pain_delivery IS
  'Retailer guide Section D — delivery reliability pain points.';

CREATE OR REPLACE FUNCTION public.touch_crm_field_visit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_crm_field_visit_updated ON public.crm_field_visits;
CREATE TRIGGER trg_crm_field_visit_updated
  BEFORE UPDATE ON public.crm_field_visits
  FOR EACH ROW EXECUTE FUNCTION public.touch_crm_field_visit();

ALTER TABLE public.crm_field_visits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crm_field_visits_hife" ON public.crm_field_visits;
CREATE POLICY "crm_field_visits_hife" ON public.crm_field_visits
  FOR ALL TO authenticated
  USING (private.can_access_hife_crm())
  WITH CHECK (private.can_access_hife_crm());

-- Mirror latest retailer intelligence onto linked pharmacy customer (penetration JSON)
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

DROP TRIGGER IF EXISTS trg_sync_retailer_field_visit ON public.crm_field_visits;
CREATE TRIGGER trg_sync_retailer_field_visit
  AFTER INSERT OR UPDATE ON public.crm_field_visits
  FOR EACH ROW
  WHEN (NEW.visit_type = 'retailer' AND NEW.customer_id IS NOT NULL)
  EXECUTE FUNCTION public.sync_retailer_field_visit_to_customer();
