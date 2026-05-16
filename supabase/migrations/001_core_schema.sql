-- =============================================================
-- Migration: 001_core_schema.sql
-- Purpose:   Core accounting tables, realtime, and seed data
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Supporting enums
-- ----------------------------------------------------------------
CREATE TYPE public.daily_collection_status AS ENUM (
  'pending',
  'confirmed',
  'discrepancy'
);

CREATE TYPE public.due_collection_status AS ENUM (
  'pending',
  'partial',
  'received'
);

CREATE TYPE public.account_type AS ENUM (
  'asset',
  'liability',
  'equity',
  'expense',
  'revenue'
);

CREATE TYPE public.currency AS ENUM (
  'USD',
  'SSP'
);

CREATE TYPE public.audit_action AS ENUM (
  'INSERT',
  'UPDATE',
  'DELETE'
);

-- ----------------------------------------------------------------
-- 2. forex_rates
-- ----------------------------------------------------------------
CREATE TABLE public.forex_rates (
  id             uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  rate           numeric(18, 6) NOT NULL CHECK (rate > 0),
  effective_date date           NOT NULL,
  set_by         uuid           REFERENCES auth.users(id),
  source_note    text,
  created_at     timestamptz    NOT NULL DEFAULT now()
);

ALTER TABLE public.forex_rates ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 3. daily_collections
-- ----------------------------------------------------------------
CREATE TABLE public.daily_collections (
  id             uuid                          PRIMARY KEY DEFAULT gen_random_uuid(),
  date           date                          NOT NULL,
  net_sales_usd  numeric(18, 2)                NOT NULL DEFAULT 0,
  submitted_usd  numeric(18, 2)                NOT NULL DEFAULT 0,
  submitted_ssp  numeric(18, 2)                NOT NULL DEFAULT 0,
  ssp_equivalent numeric(18, 2)                NOT NULL DEFAULT 0,
  rate_used      numeric(18, 6)                NOT NULL,
  submitted_by   uuid                          REFERENCES auth.users(id),
  confirmed_by   uuid                          REFERENCES auth.users(id),
  status         public.daily_collection_status NOT NULL DEFAULT 'pending',
  notes          text,
  created_at     timestamptz                   NOT NULL DEFAULT now()
);

ALTER TABLE public.daily_collections ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 4. due_collections
-- ----------------------------------------------------------------
CREATE TABLE public.due_collections (
  id              uuid                        PRIMARY KEY DEFAULT gen_random_uuid(),
  date            date                        NOT NULL,
  customer_name   text                        NOT NULL,
  amount_usd      numeric(18, 2)              NOT NULL DEFAULT 0,
  amount_ssp      numeric(18, 2)              NOT NULL DEFAULT 0,
  collected_by    uuid                        REFERENCES auth.users(id),
  collector_role  public.app_role,
  collection_type text,
  status          public.due_collection_status NOT NULL DEFAULT 'pending',
  outstanding_usd numeric(18, 2)              NOT NULL DEFAULT 0,
  notes           text,
  created_at      timestamptz                 NOT NULL DEFAULT now()
);

ALTER TABLE public.due_collections ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 5. accounts
-- ----------------------------------------------------------------
CREATE TABLE public.accounts (
  id         uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text                NOT NULL,
  type       public.account_type NOT NULL,
  currency   public.currency     NOT NULL DEFAULT 'USD',
  balance    numeric(18, 2)      NOT NULL DEFAULT 0,
  is_system  boolean             NOT NULL DEFAULT false,
  created_at timestamptz         NOT NULL DEFAULT now()
);

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 6. transfers
-- ----------------------------------------------------------------
CREATE TABLE public.transfers (
  id                 uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  date               date            NOT NULL DEFAULT CURRENT_DATE,
  from_account_id    uuid            NOT NULL REFERENCES public.accounts(id),
  to_account_id      uuid            NOT NULL REFERENCES public.accounts(id),
  amount             numeric(18, 2)  NOT NULL CHECK (amount > 0),
  currency           public.currency NOT NULL,
  exchange_rate_used numeric(18, 6),
  note               text,
  created_by         uuid            REFERENCES auth.users(id),
  created_at         timestamptz     NOT NULL DEFAULT now(),
  CONSTRAINT transfers_different_accounts CHECK (from_account_id <> to_account_id)
);

ALTER TABLE public.transfers ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 7. audit_log
--    record_id is uuid — all audited tables use uuid PKs.
--    system_settings (integer PK) is intentionally excluded from
--    auditing per migration 004.
-- ----------------------------------------------------------------
CREATE TABLE public.audit_log (
  id           uuid                PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name   text                NOT NULL,
  record_id    uuid                NOT NULL,
  action       public.audit_action NOT NULL,
  old_data     jsonb,
  new_data     jsonb,
  performed_by uuid                REFERENCES auth.users(id),
  performed_at timestamptz         NOT NULL DEFAULT now()
);

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 8. system_settings (singleton)
--    CHECK (id = 1) enforces exactly one row at the DB level.
-- ----------------------------------------------------------------
CREATE TABLE public.system_settings (
  id              integer     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  modules_enabled jsonb       NOT NULL DEFAULT '{}'::jsonb,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------
-- 9. Realtime
-- ----------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE public.daily_collections;
ALTER PUBLICATION supabase_realtime ADD TABLE public.due_collections;
ALTER PUBLICATION supabase_realtime ADD TABLE public.forex_rates;

-- ----------------------------------------------------------------
-- 10. Seed: system_settings singleton
-- ----------------------------------------------------------------
INSERT INTO public.system_settings (id, modules_enabled)
VALUES (
  1,
  '{
    "forex": true,
    "daily_collections": true,
    "due_collections": true,
    "accounts": true,
    "transfers": true,
    "audit": true
  }'::jsonb
)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------
-- 11. Seed: default chart of accounts
--     All marked is_system = true so application code can treat
--     them as protected and avoid accidental deletion.
-- ----------------------------------------------------------------
INSERT INTO public.accounts (name, type, currency, is_system) VALUES
  ('Cash (USD)',           'asset',     'USD', true),
  ('Cash (SSP)',           'asset',     'SSP', true),
  ('Bank Account (USD)',   'asset',     'USD', true),
  ('Accounts Receivable',  'asset',     'USD', true),
  ('Accounts Payable',     'liability', 'USD', true),
  ('Goodwill',             'asset',     'USD', true),
  ('Loss Liability',       'liability', 'USD', true),
  ('Payroll Account',      'asset',     'USD', true),
  ('Expense Account',      'expense',   'USD', true);
