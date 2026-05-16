-- get_app_role() must match profiles when JWT app_metadata is missing or invalid.
-- Otherwise RLS (e.g. cashbook_entries.write_roles_insert) rejects inserts from
-- SECURITY DEFINER RPCs that already authorized via profiles — e.g. submit_custody.

CREATE OR REPLACE FUNCTION public.get_app_role()
  RETURNS public.app_role
  LANGUAGE plpgsql
  STABLE
  SECURITY INVOKER
  SET search_path = public
AS $$
DECLARE
  jwt_raw text := auth.jwt() -> 'app_metadata' ->> 'app_role';
BEGIN
  IF jwt_raw IS NOT NULL AND length(trim(jwt_raw)) > 0 THEN
    BEGIN
      RETURN trim(jwt_raw)::public.app_role;
    EXCEPTION
      WHEN invalid_text_representation THEN
        NULL;
    END;
  END IF;

  RETURN (SELECT p.app_role FROM public.profiles p WHERE p.id = auth.uid());
END;
$$;
