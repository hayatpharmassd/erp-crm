-- Rep readiness: document vault onboarding types; EWA trust score + trusted auto-approve (Phase 2+, 100% videos, ≤20% accrued).

-- ----------------------------------------------------------------
-- Document vault: territory map & product quiz (onboarding sign-off)
-- ----------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'document_vault_type' AND e.enumlabel = 'territory_map'
  ) THEN
    ALTER TYPE public.document_vault_type ADD VALUE 'territory_map';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'document_vault_type' AND e.enumlabel = 'product_quiz'
  ) THEN
    ALTER TYPE public.document_vault_type ADD VALUE 'product_quiz';
  END IF;
END $$;

-- ----------------------------------------------------------------
-- Advance requests: trust score + auto-approval flag
-- ----------------------------------------------------------------
ALTER TABLE public.advance_requests
  ADD COLUMN IF NOT EXISTS trust_score smallint NOT NULL DEFAULT 0
    CHECK (trust_score >= 0 AND trust_score <= 100),
  ADD COLUMN IF NOT EXISTS auto_approved boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.advance_requests.trust_score IS
  '0–100 onboarding trust signal: 100 when Phase ≥2, HQ published ≥1 training video, and rep completed all clips.';
COMMENT ON COLUMN public.advance_requests.auto_approved IS
  'True when system approved at submit time (trusted path ≤20%% accrued).';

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
  v_phase smallint;
  v_total int;
  v_completed int;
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

  SELECT public.commercial_onboarding_phase_for_employee(NEW.employee_id) INTO v_phase;

  SELECT COUNT(*)::int INTO v_total
  FROM public.crm_product_battlecards
  WHERE training_video_url IS NOT NULL AND btrim(training_video_url) <> '';

  SELECT COUNT(DISTINCT evv.battlecard_id)::int INTO v_completed
  FROM public.employee_video_views evv
  WHERE evv.employee_id = NEW.employee_id
    AND evv.completed_at IS NOT NULL;

  NEW.trust_score := CASE
    WHEN v_phase IS NOT NULL AND v_phase >= 2 AND v_total > 0 AND v_completed >= v_total THEN 100
    WHEN v_total > 0 THEN LEAST(
      99,
      GREATEST(0, FLOOR((100.0 * v_completed::numeric) / NULLIF(v_total, 0)::numeric))::int
    )::smallint
    ELSE 0::smallint
  END;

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

CREATE OR REPLACE FUNCTION public.trg_advance_requests_trusted_auto_approve()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc numeric;
  v_phase smallint;
  v_total int;
  v_completed int;
  v_trust_qualifies boolean;
  v_cap_trust numeric;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.admin_override, false) OR NEW.status IS DISTINCT FROM 'pending' THEN
    RETURN NEW;
  END IF;

  SELECT public.accrued_salary_to_date(NEW.employee_id) INTO v_acc;
  SELECT public.commercial_onboarding_phase_for_employee(NEW.employee_id) INTO v_phase;

  SELECT COUNT(*)::int INTO v_total
  FROM public.crm_product_battlecards
  WHERE training_video_url IS NOT NULL AND btrim(training_video_url) <> '';

  SELECT COUNT(DISTINCT evv.battlecard_id)::int INTO v_completed
  FROM public.employee_video_views evv
  WHERE evv.employee_id = NEW.employee_id
    AND evv.completed_at IS NOT NULL;

  v_trust_qualifies :=
    v_phase IS NOT NULL
    AND v_phase >= 2
    AND v_total > 0
    AND v_completed >= v_total;

  v_cap_trust := ROUND(v_acc * 0.20, 2);

  IF v_trust_qualifies AND NEW.amount <= v_cap_trust THEN
    UPDATE public.advance_requests
    SET status = 'approved',
        reviewed_at = now(),
        reviewed_by = NULL,
        auto_approved = true
    WHERE id = NEW.id
      AND status = 'pending';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_advance_requests_trusted_auto ON public.advance_requests;
CREATE TRIGGER trg_advance_requests_trusted_auto
  AFTER INSERT ON public.advance_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_advance_requests_trusted_auto_approve();
