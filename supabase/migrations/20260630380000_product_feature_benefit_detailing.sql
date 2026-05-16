-- Marketing & detailing: Feature/Benefit talking points on product SKUs (Med Rep detailing view).

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS feature_1 text,
  ADD COLUMN IF NOT EXISTS benefit_1 text,
  ADD COLUMN IF NOT EXISTS feature_2 text,
  ADD COLUMN IF NOT EXISTS benefit_2 text,
  ADD COLUMN IF NOT EXISTS feature_3 text,
  ADD COLUMN IF NOT EXISTS benefit_3 text;

COMMENT ON COLUMN public.products.feature_1 IS 'Detailing feature (talking point 1 headline).';
COMMENT ON COLUMN public.products.benefit_1 IS 'Detailing benefit (talking point 1 — clinical value for HCP).';
COMMENT ON COLUMN public.products.feature_2 IS 'Detailing feature (talking point 2 headline).';
COMMENT ON COLUMN public.products.benefit_2 IS 'Detailing benefit (talking point 2).';
COMMENT ON COLUMN public.products.feature_3 IS 'Detailing feature (talking point 3 headline).';
COMMENT ON COLUMN public.products.benefit_3 IS 'Detailing benefit (talking point 3).';
