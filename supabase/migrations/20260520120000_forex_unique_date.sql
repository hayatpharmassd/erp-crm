-- Deduplicate forex_rates keeping the latest row per effective_date,
-- then add a unique constraint so upserts work correctly.
DELETE FROM public.forex_rates
WHERE id NOT IN (
  SELECT DISTINCT ON (effective_date) id
  FROM public.forex_rates
  ORDER BY effective_date, created_at DESC
);

ALTER TABLE public.forex_rates
  ADD CONSTRAINT forex_rates_effective_date_unique UNIQUE (effective_date);
