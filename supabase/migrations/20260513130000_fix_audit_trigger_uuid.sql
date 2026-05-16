-- fn_audit_trigger declared _record_id as text and cast NEW.id::text,
-- then tried to INSERT text into audit_log.record_id uuid.
-- PL/pgSQL does not apply an implicit text→uuid cast, so every
-- soft-delete UPDATE triggered a type error and rolled back.
-- Fix: declare _record_id as uuid, remove the redundant ::text casts.

CREATE OR REPLACE FUNCTION fn_audit_trigger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _record_id uuid;
  _old_data  jsonb;
  _new_data  jsonb;
  _role      text;
BEGIN
  _role := auth.jwt() ->> 'app_role';

  IF TG_OP = 'DELETE' THEN
    _record_id := OLD.id;
    _old_data  := to_jsonb(OLD);
    _new_data  := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    _record_id := NEW.id;
    _old_data  := to_jsonb(OLD);
    _new_data  := to_jsonb(NEW);
  ELSE
    _record_id := NEW.id;
    _old_data  := NULL;
    _new_data  := to_jsonb(NEW);
  END IF;

  INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, performed_by)
  VALUES (
    TG_TABLE_NAME,
    _record_id,
    TG_OP::audit_action,
    _old_data,
    _new_data,
    auth.uid()
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
