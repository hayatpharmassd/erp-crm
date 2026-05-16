-- Username login (resolve to email for Supabase Auth) + optional app lock PIN (bcrypt via pgcrypto)

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ----------------------------------------------------------------
-- profiles: username + app lock (hash never readable by client)
-- ----------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username text;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS lock_pin_hash text,
  ADD COLUMN IF NOT EXISTS lock_pin_set_at timestamptz;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS app_lock_enabled boolean
  GENERATED ALWAYS AS (lock_pin_hash IS NOT NULL) STORED;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_username_format_ck;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_format_ck
  CHECK (username IS NULL OR username ~ '^[a-zA-Z0-9._-]{3,32}$');

CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_uidx
  ON public.profiles (lower(username))
  WHERE username IS NOT NULL AND btrim(username) <> '';

-- ----------------------------------------------------------------
-- New user trigger: optional username from sign-up metadata
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.handle_new_user()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_username text := NULLIF(btrim(NEW.raw_user_meta_data ->> 'username'), '');
BEGIN
  INSERT INTO public.profiles (id, email, full_name, status, username)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', ''),
    'pending',
    CASE
      WHEN v_username IS NOT NULL AND v_username ~ '^[a-zA-Z0-9._-]{3,32}$' THEN v_username
      ELSE NULL
    END
  );
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------
-- Resolve username or email → auth email (for signInWithPassword)
-- Callable by anon so login page can look up before session exists.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier text)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  t text := btrim(COALESCE(p_identifier, ''));
  found_email text;
BEGIN
  IF length(t) = 0 THEN
    RETURN NULL;
  END IF;

  SELECT p.email INTO found_email
  FROM public.profiles p
  WHERE p.status = 'active'
    AND (
      lower(p.email) = lower(t)
      OR (p.username IS NOT NULL AND lower(p.username) = lower(t))
    )
  ORDER BY p.created_at DESC
  LIMIT 1;

  RETURN found_email;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO anon;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO authenticated;

-- ----------------------------------------------------------------
-- App lock PIN (4–12 digits), bcrypt hash in lock_pin_hash
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_app_lock_pin(p_pin text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, extensions
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND lock_pin_hash IS NOT NULL) THEN
    RAISE EXCEPTION 'PIN is already set. Use Change PIN instead.';
  END IF;
  IF p_pin IS NULL OR p_pin !~ '^\d{4,12}$' THEN
    RAISE EXCEPTION 'PIN must be 4 to 12 digits';
  END IF;

  UPDATE public.profiles
  SET
    lock_pin_hash   = extensions.crypt(p_pin, extensions.gen_salt('bf')),
    lock_pin_set_at = now()
  WHERE id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.change_app_lock_pin(p_old_pin text, p_new_pin text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, extensions
AS $$
DECLARE
  h text;
BEGIN
  SELECT lock_pin_hash INTO h FROM public.profiles WHERE id = auth.uid();
  IF h IS NULL THEN
    RAISE EXCEPTION 'No PIN is set yet';
  END IF;
  IF p_old_pin IS NULL OR p_old_pin !~ '^\d{4,12}$' OR h IS DISTINCT FROM extensions.crypt(p_old_pin, h) THEN
    RAISE EXCEPTION 'Current PIN is incorrect';
  END IF;
  IF p_new_pin IS NULL OR p_new_pin !~ '^\d{4,12}$' THEN
    RAISE EXCEPTION 'New PIN must be 4 to 12 digits';
  END IF;

  UPDATE public.profiles
  SET
    lock_pin_hash   = extensions.crypt(p_new_pin, extensions.gen_salt('bf')),
    lock_pin_set_at = now()
  WHERE id = auth.uid();
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_app_lock_pin(p_pin text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, extensions
AS $$
DECLARE
  h text;
BEGIN
  SELECT lock_pin_hash INTO h FROM public.profiles WHERE id = auth.uid();
  IF h IS NULL THEN
    RETURN false;
  END IF;
  IF p_pin IS NULL OR p_pin !~ '^\d{4,12}$' THEN
    RETURN false;
  END IF;
  RETURN h = extensions.crypt(p_pin, h);
END;
$$;

CREATE OR REPLACE FUNCTION public.clear_app_lock_pin(p_current_pin text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, extensions
AS $$
DECLARE
  h text;
BEGIN
  SELECT lock_pin_hash INTO h FROM public.profiles WHERE id = auth.uid();
  IF h IS NULL THEN
    RETURN;
  END IF;
  IF p_current_pin IS NULL OR p_current_pin !~ '^\d{4,12}$' OR h IS DISTINCT FROM extensions.crypt(p_current_pin, h) THEN
    RAISE EXCEPTION 'Current PIN is incorrect';
  END IF;

  UPDATE public.profiles
  SET lock_pin_hash = NULL, lock_pin_set_at = NULL
  WHERE id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.set_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.change_app_lock_pin(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.clear_app_lock_pin(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_app_lock_pin(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.change_app_lock_pin(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_app_lock_pin(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.clear_app_lock_pin(text) TO authenticated;
