-- =============================================================
-- Migration: 017_notifications.sql
-- Purpose:   In-app notification system with triggers
-- =============================================================

-- ----------------------------------------------------------------
-- 1. Notifications table
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid        REFERENCES public.profiles(id) ON DELETE CASCADE,
  title        text        NOT NULL,
  message      text        NOT NULL,
  type         text        NOT NULL DEFAULT 'info'
                           CHECK (type IN ('info','warning','success','error')),
  read         boolean     NOT NULL DEFAULT false,
  action_url   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own_notifications_all" ON public.notifications
  FOR ALL TO authenticated
  USING (recipient_id = auth.uid());

-- ----------------------------------------------------------------
-- 2. Helper: notify a single user
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.notify_user(
  p_recipient_id uuid,
  p_title        text,
  p_message      text,
  p_type         text    DEFAULT 'info',
  p_action_url   text    DEFAULT NULL
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  IF p_recipient_id IS NULL THEN RETURN; END IF;
  INSERT INTO public.notifications (recipient_id, title, message, type, action_url)
  VALUES (p_recipient_id, p_title, p_message, p_type, p_action_url);
END;
$$;

-- ----------------------------------------------------------------
-- 3. Helper: notify all active users of a given role
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.notify_role(
  p_role       text,
  p_title      text,
  p_message    text,
  p_type       text DEFAULT 'info',
  p_action_url text DEFAULT NULL
) RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (recipient_id, title, message, type, action_url)
  SELECT id, p_title, p_message, p_type, p_action_url
  FROM   public.profiles
  WHERE  app_role = p_role::public.app_role
    AND  status   = 'active';
END;
$$;

-- ----------------------------------------------------------------
-- 4. Trigger: custody submission created → notify AA
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_custody_submit_notify()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE v_from_name text;
BEGIN
  SELECT full_name INTO v_from_name FROM public.profiles WHERE id = NEW.from_profile_id;
  PERFORM private.notify_user(
    NEW.to_profile_id,
    'Cash Submitted',
    COALESCE(v_from_name, 'Wholesale Manager') || ' submitted cash for confirmation',
    'info',
    '/custody'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_custody_submit ON public.custody_submissions;
CREATE TRIGGER notify_custody_submit
  AFTER INSERT ON public.custody_submissions
  FOR EACH ROW EXECUTE FUNCTION private.trg_custody_submit_notify();

-- ----------------------------------------------------------------
-- 5. Trigger: custody confirmed/discrepancy → notify WM
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_custody_confirm_notify()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE v_confirmer text;
BEGIN
  IF OLD.status = NEW.status THEN RETURN NEW; END IF;

  SELECT full_name INTO v_confirmer
  FROM public.profiles WHERE id = NEW.confirmed_by;

  IF NEW.status = 'confirmed' THEN
    PERFORM private.notify_user(
      NEW.from_profile_id,
      'Submission Confirmed',
      'Your cash submission was confirmed by ' || COALESCE(v_confirmer, 'Accounting'),
      'success',
      '/custody'
    );
  ELSIF NEW.status = 'discrepancy' THEN
    PERFORM private.notify_user(
      NEW.from_profile_id,
      'Discrepancy Flagged',
      'A discrepancy was flagged on your submission' ||
        CASE WHEN NEW.discrepancy_note IS NOT NULL THEN ': ' || NEW.discrepancy_note ELSE '' END,
      'error',
      '/custody'
    );
    PERFORM private.notify_role(
      'accountant',
      'Discrepancy Flagged',
      'Custody discrepancy from ' ||
        COALESCE((SELECT full_name FROM public.profiles WHERE id = NEW.from_profile_id), 'WM'),
      'warning',
      '/reports/discrepancy'
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_custody_confirm ON public.custody_submissions;
CREATE TRIGGER notify_custody_confirm
  AFTER UPDATE ON public.custody_submissions
  FOR EACH ROW EXECUTE FUNCTION private.trg_custody_confirm_notify();

-- ----------------------------------------------------------------
-- 6. Trigger: expense pending_approval → notify accountants + admins
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_expense_approval_notify()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'pending_approval' THEN RETURN NEW; END IF;

  PERFORM private.notify_role(
    'accountant',
    'Expense Needs Approval',
    'Expense requires approval: ' || NEW.description ||
      ' — ' || NEW.amount || ' ' || NEW.currency,
    'warning',
    '/expenses'
  );
  PERFORM private.notify_role(
    'admin',
    'Expense Needs Approval',
    'Expense requires approval: ' || NEW.description ||
      ' — ' || NEW.amount || ' ' || NEW.currency,
    'warning',
    '/expenses'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_expense_pending ON public.expenses;
CREATE TRIGGER notify_expense_pending
  AFTER INSERT ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION private.trg_expense_approval_notify();

-- ----------------------------------------------------------------
-- 7. Trigger: new pending user → notify admins
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.trg_new_user_notify()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'pending' THEN RETURN NEW; END IF;
  PERFORM private.notify_role(
    'admin',
    'New User Registration',
    COALESCE(NULLIF(NEW.full_name,''), NEW.email) || ' is awaiting approval',
    'info',
    '/admin/users'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_new_user ON public.profiles;
CREATE TRIGGER notify_new_user
  AFTER INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.trg_new_user_notify();
