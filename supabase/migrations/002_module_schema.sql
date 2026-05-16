-- =============================================================
-- Migration: 002_module_schema.sql
-- Purpose:   Module tables: receivables, payables, expenses,
--            employees, payroll, and assets
-- =============================================================

-- ----------------------------------------------------------------
-- Supporting enums
-- ----------------------------------------------------------------
CREATE TYPE public.receivable_status AS ENUM ('pending', 'partial', 'received', 'overdue');
CREATE TYPE public.payable_status    AS ENUM ('pending', 'partial', 'paid',      'overdue');
CREATE TYPE public.expense_status    AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE public.payroll_status    AS ENUM ('draft', 'finalized');

-- ----------------------------------------------------------------
-- receivables
-- ----------------------------------------------------------------
CREATE TABLE public.receivables (
  id              uuid                     PRIMARY KEY DEFAULT gen_random_uuid(),
  date            date                     NOT NULL DEFAULT CURRENT_DATE,
  customer_name   text                     NOT NULL,
  description     text,
  amount_usd      numeric(18, 2)           NOT NULL DEFAULT 0,
  amount_ssp      numeric(18, 2)           NOT NULL DEFAULT 0,
  outstanding_usd numeric(18, 2)           NOT NULL DEFAULT 0,
  due_date        date,
  status          public.receivable_status NOT NULL DEFAULT 'pending',
  account_id      uuid                     REFERENCES public.accounts(id),
  created_by      uuid                     REFERENCES auth.users(id),
  created_at      timestamptz              NOT NULL DEFAULT now()
);

ALTER TABLE public.receivables ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- payables
-- ----------------------------------------------------------------
CREATE TABLE public.payables (
  id            uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  date          date                  NOT NULL DEFAULT CURRENT_DATE,
  vendor_name   text                  NOT NULL,
  description   text,
  amount_usd    numeric(18, 2)        NOT NULL DEFAULT 0,
  amount_ssp    numeric(18, 2)        NOT NULL DEFAULT 0,
  outstanding_usd numeric(18, 2)      NOT NULL DEFAULT 0,
  due_date      date,
  status        public.payable_status NOT NULL DEFAULT 'pending',
  account_id    uuid                  REFERENCES public.accounts(id),
  created_by    uuid                  REFERENCES auth.users(id),
  created_at    timestamptz           NOT NULL DEFAULT now()
);

ALTER TABLE public.payables ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- expenses
-- ----------------------------------------------------------------
CREATE TABLE public.expenses (
  id           uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  date         date                  NOT NULL DEFAULT CURRENT_DATE,
  description  text                  NOT NULL,
  amount       numeric(18, 2)        NOT NULL CHECK (amount >= 0),
  currency     public.currency       NOT NULL DEFAULT 'USD',
  category     text,
  account_id   uuid                  REFERENCES public.accounts(id),
  receipt_url  text,
  submitted_by uuid                  REFERENCES auth.users(id),
  approved_by  uuid                  REFERENCES auth.users(id),
  status       public.expense_status NOT NULL DEFAULT 'pending',
  created_at   timestamptz           NOT NULL DEFAULT now()
);

ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- employees
-- ----------------------------------------------------------------
CREATE TABLE public.employees (
  id          uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name   text            NOT NULL,
  position    text,
  department  text,
  salary_usd  numeric(18, 2)  NOT NULL DEFAULT 0,
  salary_ssp  numeric(18, 2)  NOT NULL DEFAULT 0,
  currency    public.currency NOT NULL DEFAULT 'USD',
  hire_date   date,
  phone       text,
  email       text,
  is_active   boolean         NOT NULL DEFAULT true,
  created_at  timestamptz     NOT NULL DEFAULT now()
);

ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- payroll_runs
-- ----------------------------------------------------------------
CREATE TABLE public.payroll_runs (
  id               uuid                  PRIMARY KEY DEFAULT gen_random_uuid(),
  month_label      text                  NOT NULL,
  total_amount_usd numeric(18, 2)        NOT NULL DEFAULT 0,
  total_amount_ssp numeric(18, 2)        NOT NULL DEFAULT 0,
  status           public.payroll_status NOT NULL DEFAULT 'draft',
  run_by           uuid                  REFERENCES auth.users(id),
  finalized_at     timestamptz,
  created_at       timestamptz           NOT NULL DEFAULT now()
);

ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- payroll_run_items
-- ----------------------------------------------------------------
CREATE TABLE public.payroll_run_items (
  id             uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_run_id uuid            NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id    uuid            NOT NULL REFERENCES public.employees(id),
  salary_usd     numeric(18, 2)  NOT NULL DEFAULT 0,
  salary_ssp     numeric(18, 2)  NOT NULL DEFAULT 0,
  deductions     numeric(18, 2)  NOT NULL DEFAULT 0,
  net_pay_usd    numeric(18, 2)  NOT NULL DEFAULT 0,
  net_pay_ssp    numeric(18, 2)  NOT NULL DEFAULT 0,
  currency       public.currency NOT NULL DEFAULT 'USD',
  notes          text,
  created_at     timestamptz     NOT NULL DEFAULT now()
);

ALTER TABLE public.payroll_run_items ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- assets
-- ----------------------------------------------------------------
CREATE TABLE public.assets (
  id                uuid            PRIMARY KEY DEFAULT gen_random_uuid(),
  name              text            NOT NULL,
  category          text,
  purchase_date     date,
  purchase_value    numeric(18, 2)  NOT NULL DEFAULT 0,
  current_value     numeric(18, 2)  NOT NULL DEFAULT 0,
  currency          public.currency NOT NULL DEFAULT 'USD',
  depreciation_rate numeric(5, 4)   NOT NULL DEFAULT 0 CHECK (depreciation_rate >= 0 AND depreciation_rate <= 1),
  is_active         boolean         NOT NULL DEFAULT true,
  notes             text,
  created_at        timestamptz     NOT NULL DEFAULT now()
);

ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
