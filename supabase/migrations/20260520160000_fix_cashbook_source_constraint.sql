-- Migration 018 (invoices) dropped and recreated cashbook_entries_source_check,
-- accidentally removing 'ssp_exchange' and 'correction' that migration 012 had added.
-- This causes perform_ssp_exchange and perform_correction to fail with a CHECK violation.
-- Restore the full set of allowed source values.

ALTER TABLE public.cashbook_entries
  DROP CONSTRAINT IF EXISTS cashbook_entries_source_check;

ALTER TABLE public.cashbook_entries
  ADD CONSTRAINT cashbook_entries_source_check
    CHECK (source IN (
      'manual',
      'expense',
      'collection',
      'transfer',
      'payroll',
      'custody',
      'invoice',
      'ssp_exchange',
      'correction'
    ));
