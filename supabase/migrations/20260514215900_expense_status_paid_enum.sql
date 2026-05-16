-- Must run in its own transaction before 20260514220000 can reference 'paid'.
-- PostgreSQL forbids using a newly-added enum value in the same transaction it was created.
ALTER TYPE public.expense_status ADD VALUE IF NOT EXISTS 'paid';
