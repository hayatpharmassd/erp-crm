-- HIFE HR Suite phase 2: accrued pay, advance requests (40% cap + admin override), document vault, kudos.

-- ----------------------------------------------------------------
-- 1. Employee monthly base for accruals (optional override of salary_usd/ssp)
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS base_salary numeric(18, 2)
    CHECK (base_salary IS NULL OR base_salary >= 0);

COMMENT ON COLUMN public.employees.base_salary IS
  'Monthly base gross for accrual math; when NULL, accrued_salary_to_date() uses salary_usd or salary_ssp by currency.';

UPDATE public.employees
SET base_salary = ROUND(
  CASE WHEN currency = 'USD' THEN salary_usd ELSE salary_ssp END::numeric,
  2
)
WHERE base_salary IS NULL;

-- ----------------------------------------------------------------
-- 2. Accrued salary to date (linear proration by calendar day)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.accrued_salary_to_date(
  p_employee_id uuid,
  p_as_of        date DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_emp     public.employees%ROWTYPE;
  v_monthly numeric;
  v_dim     integer;
  v_dom     integer;
BEGIN
  SELECT * INTO v_emp
  FROM public.employees
  WHERE id = p_employee_id AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_monthly := COALESCE(
    v_emp.base_salary,
    CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE v_emp.salary_ssp END::numeric
  );

  IF v_monthly IS NULL OR v_monthly <= 0 THEN
    RETURN 0;
  END IF;

  v_dim := EXTRACT(
    DAY FROM (date_trunc('month', p_as_of::timestamp) + interval '1 month - 1 day')
  )::integer;

  v_dom := LEAST(
    EXTRACT(DAY FROM p_as_of)::integer,
    v_dim
  );

  RETURN ROUND(v_monthly * (v_dom::numeric / v_dim::numeric), 2);
END;
$$;

REVOKE ALL ON FUNCTION public.accrued_salary_to_date(uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accrued_salary_to_date(uuid, date) TO authenticated;

COMMENT ON FUNCTION public.accrued_salary_to_date(uuid, date) IS
  'Month-to-date linear accrual of monthly base pay (base_salary or salary by currency).';

-- ----------------------------------------------------------------
-- 3. Advance requests (precursor to finance-recorded salary advances)
-- ----------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.advance_request_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.advance_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id       uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  currency          public.currency NOT NULL,
  amount            numeric(18, 2) NOT NULL CHECK (amount > 0),
  reason            text,
  status            public.advance_request_status NOT NULL DEFAULT 'pending',
  repayment_month   date NOT NULL,
  admin_override    boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  reviewed_at       timestamptz,
  reviewed_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT advance_requests_repayment_month_first
    CHECK (repayment_month = (date_trunc('month', repayment_month))::date)
);

CREATE INDEX IF NOT EXISTS advance_requests_employee_idx ON public.advance_requests (employee_id);
CREATE INDEX IF NOT EXISTS advance_requests_status_idx ON public.advance_requests (status);

COMMENT ON TABLE public.advance_requests IS
  'Staff advance requests; amount validated against 40% of accrued_salary_to_date unless admin_override by org admin.';

CREATE OR REPLACE FUNCTION public.touch_advance_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_advance_requests_touch_updated ON public.advance_requests;
CREATE TRIGGER trg_advance_requests_touch_updated
  BEFORE UPDATE ON public.advance_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_advance_requests_updated_at();

CREATE OR REPLACE FUNCTION public.trg_advance_requests_cap_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc numeric;
  v_cap numeric;
  v_role public.app_role;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM 'pending' THEN
    IF NEW.amount IS DISTINCT FROM OLD.amount
      OR NEW.admin_override IS DISTINCT FROM OLD.admin_override
      OR NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN
      RAISE EXCEPTION 'Advance request is no longer editable in those fields once decided.';
    END IF;
    RETURN NEW;
  END IF;

  SELECT public.accrued_salary_to_date(NEW.employee_id) INTO v_acc;
  v_cap := ROUND(v_acc * 0.4, 2);

  IF NEW.amount > v_cap THEN
    IF NOT COALESCE(NEW.admin_override, false) THEN
      RAISE EXCEPTION
        'Advance exceeds 40%% of accrued salary to date (max %, accrued %, requested %).',
        v_cap, v_acc, NEW.amount
        USING ERRCODE = 'check_violation';
    END IF;

    SELECT app_role INTO v_role FROM public.profiles WHERE id = auth.uid();
    IF v_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION
        'Only an org administrator may submit or approve an advance above the 40%% accrual cap.'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_advance_requests_cap ON public.advance_requests;
CREATE TRIGGER trg_advance_requests_cap
  BEFORE INSERT OR UPDATE ON public.advance_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_advance_requests_cap_check();

ALTER TABLE public.advance_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "advance_requests_select_hr" ON public.advance_requests;
CREATE POLICY "advance_requests_select_hr" ON public.advance_requests
  FOR SELECT TO authenticated
  USING (private.can_manage_payroll_hr());

DROP POLICY IF EXISTS "advance_requests_select_own" ON public.advance_requests;
CREATE POLICY "advance_requests_select_own" ON public.advance_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = advance_requests.employee_id
        AND e.deleted_at IS NULL
        AND e.profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "advance_requests_insert_own" ON public.advance_requests;
CREATE POLICY "advance_requests_insert_own" ON public.advance_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending'
    AND admin_override IS NOT TRUE
    AND EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = advance_requests.employee_id
        AND e.deleted_at IS NULL
        AND e.is_active = true
        AND e.profile_id = auth.uid()
        AND e.currency = advance_requests.currency
    )
  );

DROP POLICY IF EXISTS "advance_requests_insert_hr" ON public.advance_requests;
CREATE POLICY "advance_requests_insert_hr" ON public.advance_requests
  FOR INSERT TO authenticated
  WITH CHECK (private.can_manage_payroll_hr());

DROP POLICY IF EXISTS "advance_requests_update_hr" ON public.advance_requests;
CREATE POLICY "advance_requests_update_hr" ON public.advance_requests
  FOR UPDATE TO authenticated
  USING (private.can_manage_payroll_hr())
  WITH CHECK (private.can_manage_payroll_hr());

-- ----------------------------------------------------------------
-- 4. Compliance document vault
-- ----------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.document_vault_type AS ENUM ('license', 'id', 'cert');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.document_vault (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id   uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  document_type public.document_vault_type NOT NULL,
  document_url  text NOT NULL,
  expiry_date   date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT document_vault_url_nonempty CHECK (btrim(document_url) <> '')
);

CREATE INDEX IF NOT EXISTS document_vault_employee_idx ON public.document_vault (employee_id);
CREATE INDEX IF NOT EXISTS document_vault_expiry_idx ON public.document_vault (expiry_date)
  WHERE expiry_date IS NOT NULL;

COMMENT ON TABLE public.document_vault IS 'HR compliance store: licences, IDs, certifications with optional expiry reminders.';

CREATE OR REPLACE FUNCTION public.touch_document_vault_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_document_vault_touch_updated ON public.document_vault;
CREATE TRIGGER trg_document_vault_touch_updated
  BEFORE UPDATE ON public.document_vault
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_document_vault_updated_at();

ALTER TABLE public.document_vault ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "document_vault_select_hr" ON public.document_vault;
CREATE POLICY "document_vault_select_hr" ON public.document_vault
  FOR SELECT TO authenticated
  USING (private.can_manage_payroll_hr());

DROP POLICY IF EXISTS "document_vault_select_own_employee_link" ON public.document_vault;
CREATE POLICY "document_vault_select_own_employee_link" ON public.document_vault
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = document_vault.employee_id
        AND e.deleted_at IS NULL
        AND e.profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "document_vault_mutate_hr" ON public.document_vault;
CREATE POLICY "document_vault_mutate_hr" ON public.document_vault
  FOR ALL TO authenticated
  USING (private.can_manage_payroll_hr())
  WITH CHECK (private.can_manage_payroll_hr());

-- ----------------------------------------------------------------
-- 5. Kudos / Glow Feed (minimal peer recognition)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.kudos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_profile_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kudos_message_nonempty CHECK (btrim(message) <> ''),
  CONSTRAINT kudos_not_self CHECK (from_profile_id IS DISTINCT FROM to_profile_id)
);

CREATE INDEX IF NOT EXISTS kudos_created_at_idx ON public.kudos (created_at DESC);

COMMENT ON TABLE public.kudos IS 'Peer shout-outs for HIFE Glow Feed (CRM landing).';

ALTER TABLE public.kudos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "kudos_select_authenticated" ON public.kudos;
CREATE POLICY "kudos_select_authenticated" ON public.kudos
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "kudos_insert_self_from" ON public.kudos;
CREATE POLICY "kudos_insert_self_from" ON public.kudos
  FOR INSERT TO authenticated
  WITH CHECK (from_profile_id = auth.uid());

-- ----------------------------------------------------------------
-- 6. Profile picker for kudos (Supabase client cannot always read full profiles)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_profiles_for_kudos(p_limit integer DEFAULT 200)
RETURNS TABLE (id uuid, full_name text, app_role public.app_role)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.id, p.full_name, p.app_role
  FROM public.profiles p
  WHERE p.status = 'active'
    AND auth.uid() IS NOT NULL
    AND p.id IS DISTINCT FROM auth.uid()
  ORDER BY p.full_name
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 500);
$$;

REVOKE ALL ON FUNCTION public.list_profiles_for_kudos(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_profiles_for_kudos(integer) TO authenticated;
