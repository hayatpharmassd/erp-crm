-- Add hr_admin to app_role enum in its own transaction so subsequent
-- migrations can reference the new value without hitting the Postgres
-- "unsafe use of new value" restriction.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'hr_admin';
