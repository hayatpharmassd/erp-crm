-- Add sales_representative and marketing_representative to app_role enum in their
-- own transaction so the next migration can reference them without hitting the
-- Postgres "unsafe use of new value" restriction.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'sales_representative';
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'marketing_representative';
