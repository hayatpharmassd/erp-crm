-- =============================================================
-- Migration: 000_preflight.sql
-- Purpose:   Core roles, profiles table, and auth helper layer
-- =============================================================

-- ----------------------------------------------------------------
-- 1. app_role enum
-- ----------------------------------------------------------------
CREATE TYPE public.app_role AS ENUM (
  'pos_attendant',
  'cashier',
  'wholesale_manager',
  'operations_manager',
  'accounting_assistant',
  'accountant',
  'auditor',
  'admin'
);

-- ----------------------------------------------------------------
-- 2. Private schema — houses SECURITY DEFINER functions so they
--    are not reachable through the Data API (public is exposed).
-- ----------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;

-- ----------------------------------------------------------------
-- 3. Profiles table
-- ----------------------------------------------------------------
CREATE TABLE public.profiles (
  id          uuid            PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       text            NOT NULL,
  full_name   text            NOT NULL DEFAULT '',
  app_role    public.app_role NOT NULL DEFAULT 'pos_attendant',
  created_at  timestamptz     NOT NULL DEFAULT now(),
  updated_at  timestamptz     NOT NULL DEFAULT now()
);

-- RLS enabled immediately — no row is readable until policies are added in 003.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------
-- 4. Auth helper functions
--    Supabase does not permit creating functions in the managed
--    `auth` schema via migrations, so these live in `public`.
--    They are still safe: `public` is the Data API schema but
--    these are plain STABLE functions, not SECURITY DEFINER, so
--    callers can only use them with their own JWT context.
-- ----------------------------------------------------------------

-- Reads app_role from the JWT app_metadata claim.
-- Uses app_metadata (not user_metadata) because user_metadata is
-- user-editable and must never be trusted for authorization.
CREATE OR REPLACE FUNCTION public.get_app_role()
  RETURNS public.app_role
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
AS $$
  SELECT (auth.jwt() -> 'app_metadata' ->> 'app_role')::public.app_role;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY INVOKER
AS $$
  SELECT public.get_app_role() = 'admin'::public.app_role;
$$;

-- ----------------------------------------------------------------
-- 5. Utility trigger functions
-- ----------------------------------------------------------------

-- Non-privileged: just stamps updated_at, safe in public schema.
CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- SECURITY DEFINER: must write to auth.users.raw_app_meta_data,
-- which is only writable by postgres/service_role. Kept in the
-- private schema so it is not callable through the Data API.
CREATE OR REPLACE FUNCTION private.sync_role_to_jwt()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, auth
AS $$
BEGIN
  UPDATE auth.users
  SET raw_app_meta_data =
        COALESCE(raw_app_meta_data, '{}'::jsonb)
        || jsonb_build_object('app_role', NEW.app_role::text)
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$;

-- SECURITY DEFINER: must INSERT into profiles bypassing RLS
-- (the trigger fires before any session context exists for the
-- new user, so their own RLS policies cannot match yet).
CREATE OR REPLACE FUNCTION private.handle_new_user()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', '')
  );
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------
-- 6. Triggers
-- ----------------------------------------------------------------

CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Fires on INSERT (new profile) and on any UPDATE that changes
-- app_role so the JWT claim stays in sync.
CREATE TRIGGER sync_role_to_jwt
  AFTER INSERT OR UPDATE OF app_role ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.sync_role_to_jwt();

-- Fires on every new Supabase Auth signup.
CREATE TRIGGER handle_new_user
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_new_user();
