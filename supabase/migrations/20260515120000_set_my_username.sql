-- Let users set/clear their own login username via SECURITY DEFINER (reliable vs direct table UPDATE + RLS edge cases).

CREATE OR REPLACE FUNCTION public.set_my_username(p_username text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v text := NULLIF(btrim(COALESCE(p_username, '')), '');
BEGIN
  IF v IS NOT NULL AND v !~ '^[a-zA-Z0-9._-]{3,32}$' THEN
    RAISE EXCEPTION 'Invalid username format (use 3–32 characters: letters, numbers, and . _ -)'
      USING ERRCODE = '23514';
  END IF;

  IF v IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id IS DISTINCT FROM auth.uid()
      AND p.username IS NOT NULL
      AND btrim(p.username) <> ''
      AND lower(p.username) = lower(v)
  ) THEN
    RAISE EXCEPTION 'That username is already taken'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.profiles
  SET username = v
  WHERE id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.set_my_username(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_my_username(text) TO authenticated;
