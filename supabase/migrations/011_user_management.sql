-- =============================================================
-- Migration: 011_user_management.sql
-- Purpose:   Controlled registration + admin user management.
--            Adds status/department/status_note to profiles,
--            gates all new sign-ups as 'pending',
--            protects sensitive profile columns from self-editing,
--            and grants admin full UPDATE access.
-- =============================================================

-- ----------------------------------------------------------------
-- 1. New profile columns
-- ----------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'suspended'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS status_note text;

-- ----------------------------------------------------------------
-- 2. All existing profiles are already active — grandfather them in
-- ----------------------------------------------------------------
UPDATE public.profiles SET status = 'active';

-- ----------------------------------------------------------------
-- 3. Update handle_new_user() so every sign-up starts as 'pending'
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.handle_new_user()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, status)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    'pending'
  );
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------
-- 4. Guard trigger — non-admins cannot change app_role / status /
--    status_note even if an UPDATE policy would otherwise allow it
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.guard_profile_protected_cols()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  IF public.get_app_role() IS DISTINCT FROM 'admin'::public.app_role THEN
    NEW.app_role    := OLD.app_role;
    NEW.status      := OLD.status;
    NEW.status_note := OLD.status_note;
  END IF;
  RETURN NEW;
END;
$$;

-- Runs before set_updated_at (alphabetical order ensures guard
-- fires before the timestamp stamp so it sees the final row)
CREATE TRIGGER guard_profile_protected
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.guard_profile_protected_cols();

-- ----------------------------------------------------------------
-- 5. RLS: add self-UPDATE policy so users can edit their own name
--    (guard trigger above prevents them from changing role/status)
-- ----------------------------------------------------------------
CREATE POLICY "self_update" ON public.profiles
  FOR UPDATE TO authenticated
  USING  (id = auth.uid())
  WITH CHECK (id = auth.uid());
