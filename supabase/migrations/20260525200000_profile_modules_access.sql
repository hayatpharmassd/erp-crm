-- Per-user module access (admin-controlled). NULL = no extra restriction beyond org settings + role.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS modules_access jsonb;

COMMENT ON COLUMN public.profiles.modules_access IS
  'When restricted=true, only module keys set to true are allowed (still subject to org modules_enabled and role). NULL = unrestricted.';
