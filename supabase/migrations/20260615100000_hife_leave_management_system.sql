-- HIFE HR Suite: leave management — requests, balances, RLS, approval balance trigger.

-- ----------------------------------------------------------------
-- 1. Enumerated types
-- ----------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.leave_type AS ENUM ('sick', 'annual', 'compassionate');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.leave_request_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMENT ON TYPE public.leave_type IS 'Kinds of time-off tracked in HIFE Leave (2026).';
COMMENT ON TYPE public.leave_request_status IS 'Workflow states for leave_requests.';

-- ----------------------------------------------------------------
-- 2. Employee leave balance (annual pool; all types draw from remaining in v1)
-- ----------------------------------------------------------------
ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS total_leave_days integer NOT NULL DEFAULT 25
    CHECK (total_leave_days >= 0),
  ADD COLUMN IF NOT EXISTS remaining_leave_days integer NOT NULL DEFAULT 25
    CHECK (remaining_leave_days >= 0);

COMMENT ON COLUMN public.employees.total_leave_days IS 'Org annual leave entitlement (calendar days) for this roster row.';
COMMENT ON COLUMN public.employees.remaining_leave_days IS 'Balance left to approve against; decremented when a request is approved.';

-- ----------------------------------------------------------------
-- 3. Leave requests
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  start_date   date NOT NULL,
  end_date     date NOT NULL,
  leave_type   public.leave_type NOT NULL,
  status       public.leave_request_status NOT NULL DEFAULT 'pending',
  reason       text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_at  timestamptz,
  reviewed_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  day_count    integer GENERATED ALWAYS AS (((end_date - start_date + 1))::integer) STORED,
  CONSTRAINT leave_requests_dates_ok CHECK (end_date >= start_date),
  CONSTRAINT leave_requests_day_count_positive CHECK (day_count > 0)
);

CREATE INDEX IF NOT EXISTS leave_requests_employee_id_idx ON public.leave_requests (employee_id);
CREATE INDEX IF NOT EXISTS leave_requests_status_dates_idx
  ON public.leave_requests (status, start_date, end_date);

COMMENT ON TABLE public.leave_requests IS 'HIFE Leave: staff requests; HR approves and balance updates on approval.';
COMMENT ON COLUMN public.leave_requests.day_count IS 'Inclusive calendar days between start_date and end_date.';

-- Touch updated_at on change
CREATE OR REPLACE FUNCTION public.touch_leave_requests_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_requests_touch_updated ON public.leave_requests;
CREATE TRIGGER trg_leave_requests_touch_updated
  BEFORE UPDATE ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_leave_requests_updated_at();

-- On approval: decrement remaining_leave_days (same transaction; rollback if insufficient)
CREATE OR REPLACE FUNCTION public.trg_leave_request_apply_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rem integer;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF OLD.status <> 'pending' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'approved' THEN
    SELECT remaining_leave_days INTO v_rem
    FROM public.employees
    WHERE id = NEW.employee_id AND deleted_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Leave approval failed: employee row not found.';
    END IF;
    IF v_rem < NEW.day_count THEN
      RAISE EXCEPTION 'Insufficient leave balance (remaining %, requested % days)', v_rem, NEW.day_count
        USING ERRCODE = 'check_violation';
    END IF;
    UPDATE public.employees
    SET remaining_leave_days = v_rem - NEW.day_count
    WHERE id = NEW.employee_id AND deleted_at IS NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_request_apply_balance ON public.leave_requests;
CREATE TRIGGER trg_leave_request_apply_balance
  AFTER UPDATE OF status ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_leave_request_apply_balance();

-- Final decisions are immutable (prevents balance drift if someone edits status via API)
CREATE OR REPLACE FUNCTION public.trg_leave_request_lock_final_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IN ('approved', 'rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Leave request is already %; status cannot be changed', OLD.status;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leave_request_lock_final_status ON public.leave_requests;
CREATE TRIGGER trg_leave_request_lock_final_status
  BEFORE UPDATE ON public.leave_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_leave_request_lock_final_status();

-- ----------------------------------------------------------------
-- 4. Coverage: approved peers in same department overlapping dates (excludes requester)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.leave_request_department_coverage(p_leave_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req public.leave_requests%ROWTYPE;
  v_emp public.employees%ROWTYPE;
  v_count integer := 0;
  v_dept text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT private.can_manage_payroll_hr() THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO v_req FROM public.leave_requests WHERE id = p_leave_request_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'not_found');
  END IF;

  SELECT * INTO v_emp FROM public.employees WHERE id = v_req.employee_id AND deleted_at IS NULL;

  v_dept := v_emp.department;

  SELECT COUNT(*)::integer INTO v_count
  FROM public.leave_requests lr
  INNER JOIN public.employees e ON e.id = lr.employee_id AND e.deleted_at IS NULL
  WHERE lr.status = 'approved'
    AND lr.employee_id IS DISTINCT FROM v_req.employee_id
    AND e.department IS NOT DISTINCT FROM v_dept
    AND lr.start_date <= v_req.end_date
    AND lr.end_date >= v_req.start_date;

  RETURN jsonb_build_object(
    'approved_peers_overlapping', v_count,
    'department', COALESCE(to_jsonb(v_dept), 'null'::jsonb),
    'scoped_to', 'approved_leave_same_department_other_employees'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.leave_request_department_coverage(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.leave_request_department_coverage(uuid) TO authenticated;

-- ----------------------------------------------------------------
-- 5. Row level security
-- ----------------------------------------------------------------
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "leave_requests_select_own_link" ON public.leave_requests;
CREATE POLICY "leave_requests_select_own_link" ON public.leave_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = leave_requests.employee_id
        AND e.deleted_at IS NULL
        AND e.profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "leave_requests_select_hr" ON public.leave_requests;
CREATE POLICY "leave_requests_select_hr" ON public.leave_requests
  FOR SELECT TO authenticated
  USING (private.can_manage_payroll_hr());

DROP POLICY IF EXISTS "leave_requests_insert_own_link" ON public.leave_requests;
CREATE POLICY "leave_requests_insert_own_link" ON public.leave_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'pending'
    AND EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.id = leave_requests.employee_id
        AND e.deleted_at IS NULL
        AND e.is_active = true
        AND e.profile_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "leave_requests_update_hr" ON public.leave_requests;
CREATE POLICY "leave_requests_update_hr" ON public.leave_requests
  FOR UPDATE TO authenticated
  USING (private.can_manage_payroll_hr())
  WITH CHECK (private.can_manage_payroll_hr());
