-- Forensic-grade unified audit logging: identity, context, severity, hash chain, PII masking.
-- Extends existing audit_log (keeps old_data/new_data for backward compatibility).

-- ----------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------
ALTER TYPE public.audit_action ADD VALUE IF NOT EXISTS 'READ';
ALTER TYPE public.audit_action ADD VALUE IF NOT EXISTS 'EXPORT';
ALTER TYPE public.audit_action ADD VALUE IF NOT EXISTS 'LOGIN';

DO $$ BEGIN
  CREATE TYPE public.audit_module AS ENUM ('ERP', 'CRM', 'FIN', 'OPS', 'HR', 'SYS');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.audit_severity AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ----------------------------------------------------------------
-- 2. Schema extensions
-- ----------------------------------------------------------------
ALTER TABLE public.audit_log
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS original_user_id uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS session_id text,
  ADD COLUMN IF NOT EXISTS device_fingerprint text,
  ADD COLUMN IF NOT EXISTS source_ip inet,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS geo_location jsonb,
  ADD COLUMN IF NOT EXISTS request_correlation_id uuid,
  ADD COLUMN IF NOT EXISTS module public.audit_module,
  ADD COLUMN IF NOT EXISTS severity_level public.audit_severity NOT NULL DEFAULT 'LOW',
  ADD COLUMN IF NOT EXISTS payload_before jsonb,
  ADD COLUMN IF NOT EXISTS payload_after jsonb,
  ADD COLUMN IF NOT EXISTS field_changes jsonb,
  ADD COLUMN IF NOT EXISTS record_count integer,
  ADD COLUMN IF NOT EXISTS resource_label text,
  ADD COLUMN IF NOT EXISTS log_hash text,
  ADD COLUMN IF NOT EXISTS prev_log_hash text,
  ADD COLUMN IF NOT EXISTS checksum text;

COMMENT ON COLUMN public.audit_log.log_hash IS 'SHA-256 chain link for this row (includes prev_log_hash + canonical payload).';
COMMENT ON COLUMN public.audit_log.checksum IS 'SHA-256 of canonical row content (integrity verification).';
COMMENT ON COLUMN public.audit_log.original_user_id IS 'Actor before impersonation/sudo, when applicable.';

CREATE INDEX IF NOT EXISTS idx_audit_log_performed_at ON public.audit_log (performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_correlation ON public.audit_log (request_correlation_id) WHERE request_correlation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON public.audit_log (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_log_severity ON public.audit_log (severity_level) WHERE severity_level IN ('HIGH', 'CRITICAL');
CREATE INDEX IF NOT EXISTS idx_audit_log_module ON public.audit_log (module);

-- Backfill identity from legacy column
UPDATE public.audit_log SET user_id = performed_by WHERE user_id IS NULL AND performed_by IS NOT NULL;
UPDATE public.audit_log SET payload_before = old_data WHERE payload_before IS NULL AND old_data IS NOT NULL;
UPDATE public.audit_log SET payload_after = new_data WHERE payload_after IS NULL AND new_data IS NOT NULL;

-- ----------------------------------------------------------------
-- 3. Append-only enforcement
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.audit_log_append_only()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$;

DROP TRIGGER IF EXISTS audit_log_no_update ON public.audit_log;
CREATE TRIGGER audit_log_no_update
  BEFORE UPDATE OR DELETE ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION private.audit_log_append_only();

-- ----------------------------------------------------------------
-- 4. PII masking (server-side for triggers)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.mask_audit_jsonb(p_data jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = public
AS $$
DECLARE
  v_key text;
  v_val jsonb;
  v_out jsonb := '{}'::jsonb;
  v_lower text;
BEGIN
  IF p_data IS NULL OR p_data = 'null'::jsonb THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_data) <> 'object' THEN
    RETURN p_data;
  END IF;

  FOR v_key, v_val IN SELECT * FROM jsonb_each(p_data) LOOP
    v_lower := lower(v_key);
    IF v_lower ~ '(password|passwd|secret|token|api_key|apikey|authorization|pin|cvv|cvc|ssn|social_security)' THEN
      v_out := v_out || jsonb_build_object(v_key, '[REDACTED]');
    ELSIF v_lower ~ '(card|credit_card|card_number|pan)' THEN
      IF jsonb_typeof(v_val) = 'string' AND length(v_val #>> '{}') >= 4 THEN
        v_out := v_out || jsonb_build_object(v_key, '****' || right(v_val #>> '{}', 4));
      ELSE
        v_out := v_out || jsonb_build_object(v_key, '[REDACTED]');
      END IF;
    ELSE
      v_out := v_out || jsonb_build_object(v_key, v_val);
    END IF;
  END LOOP;

  RETURN v_out;
END;
$$;

-- ----------------------------------------------------------------
-- 5. Module + field-level diff helpers
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.audit_module_for_table(p_table text)
  RETURNS public.audit_module
  LANGUAGE sql
  IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_table IN ('invoices', 'invoice_payments', 'invoice_payment_lines', 'customers', 'receivables') THEN 'CRM'::public.audit_module
    WHEN p_table IN ('accounts', 'transfers', 'cashbook_entries', 'journal_entries', 'journal_lines', 'payables', 'receivables', 'forex_rates') THEN 'FIN'::public.audit_module
    WHEN p_table IN ('employees', 'payroll_runs', 'payroll_run_items', 'petty_cash_floats') THEN 'HR'::public.audit_module
    WHEN p_table IN ('daily_collections', 'due_collections', 'custody_submissions', 'custody_balances', 'ssp_exchanges') THEN 'OPS'::public.audit_module
    WHEN p_table IN ('profiles', 'notifications', 'system_settings') THEN 'SYS'::public.audit_module
    ELSE 'ERP'::public.audit_module
  END;
$$;

CREATE OR REPLACE FUNCTION private.audit_field_changes(p_before jsonb, p_after jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = public
AS $$
DECLARE
  v_key text;
  v_changes jsonb := '[]'::jsonb;
BEGIN
  IF p_before IS NULL OR p_after IS NULL THEN
    RETURN NULL;
  END IF;
  FOR v_key IN
    SELECT DISTINCT k FROM (
      SELECT jsonb_object_keys(p_before) AS k
      UNION
      SELECT jsonb_object_keys(p_after) AS k
    ) s
  LOOP
    IF (p_before -> v_key) IS DISTINCT FROM (p_after -> v_key) THEN
      v_changes := v_changes || jsonb_build_array(jsonb_build_object(
        'field', v_key,
        'before', p_before -> v_key,
        'after', p_after -> v_key
      ));
    END IF;
  END LOOP;
  RETURN CASE WHEN jsonb_array_length(v_changes) = 0 THEN NULL ELSE v_changes END;
END;
$$;

-- ----------------------------------------------------------------
-- 6. Hash chain (pgcrypto)
-- ----------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION private.audit_compute_hashes(
  p_prev_hash text,
  p_canonical text
)
  RETURNS TABLE(log_hash text, checksum text)
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = public, extensions
AS $$
BEGIN
  checksum := encode(digest(p_canonical, 'sha256'), 'hex');
  log_hash := encode(digest(coalesce(p_prev_hash, '') || '|' || p_canonical, 'sha256'), 'hex');
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION private.audit_severity_for_event(
  p_action public.audit_action,
  p_record_count integer,
  p_table text
)
  RETURNS public.audit_severity
  LANGUAGE plpgsql
  IMMUTABLE
AS $$
DECLARE
  v_bulk_threshold integer := 100;
BEGIN
  IF p_action IN ('EXPORT', 'DELETE') THEN
    RETURN 'HIGH'::public.audit_severity;
  END IF;
  IF p_action = 'READ' AND coalesce(p_record_count, 0) >= v_bulk_threshold THEN
    RETURN 'HIGH'::public.audit_severity;
  END IF;
  IF p_action = 'LOGIN' THEN
    RETURN 'MEDIUM'::public.audit_severity;
  END IF;
  IF p_table IN ('accounts', 'transfers', 'payables', 'payroll_runs', 'invoice_payments') AND p_action = 'UPDATE' THEN
    RETURN 'MEDIUM'::public.audit_severity;
  END IF;
  RETURN 'LOW'::public.audit_severity;
END;
$$;

-- ----------------------------------------------------------------
-- 7. Core insert (trigger + RPC)
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.insert_audit_event(
  p_table_name        text,
  p_record_id         uuid,
  p_action            public.audit_action,
  p_payload_before    jsonb,
  p_payload_after     jsonb,
  p_user_id           uuid,
  p_original_user_id  uuid,
  p_session_id        text,
  p_device_fingerprint text,
  p_source_ip         inet,
  p_user_agent        text,
  p_geo_location      jsonb,
  p_correlation_id    uuid,
  p_module            public.audit_module,
  p_severity          public.audit_severity,
  p_record_count      integer,
  p_resource_label    text
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_id            uuid;
  v_before        jsonb;
  v_after         jsonb;
  v_changes       jsonb;
  v_prev_hash     text;
  v_canonical     text;
  v_log_hash      text;
  v_checksum      text;
  v_module        public.audit_module;
  v_severity      public.audit_severity;
  v_sess          text;
  v_corr          uuid;
  v_fp            text;
  v_ua            text;
  v_ip_txt        text;
BEGIN
  v_sess := coalesce(nullif(p_session_id, ''), nullif(current_setting('audit.session_id', true), ''));
  BEGIN
    v_corr := coalesce(
      p_correlation_id,
      nullif(current_setting('audit.correlation_id', true), '')::uuid
    );
  EXCEPTION WHEN OTHERS THEN
    v_corr := p_correlation_id;
  END;
  v_fp := coalesce(nullif(p_device_fingerprint, ''), nullif(current_setting('audit.device_fingerprint', true), ''));
  v_ua := coalesce(nullif(p_user_agent, ''), nullif(current_setting('audit.user_agent', true), ''));
  v_ip_txt := coalesce(nullif(p_source_ip::text, ''), nullif(current_setting('audit.source_ip', true), ''));

  v_before := private.mask_audit_jsonb(p_payload_before);
  v_after  := private.mask_audit_jsonb(p_payload_after);
  v_changes := private.audit_field_changes(v_before, v_after);
  v_module := coalesce(p_module, private.audit_module_for_table(p_table_name));
  v_severity := coalesce(
    p_severity,
    private.audit_severity_for_event(p_action, p_record_count, p_table_name)
  );

  SELECT log_hash INTO v_prev_hash
    FROM public.audit_log
   ORDER BY performed_at DESC, id DESC
   LIMIT 1;

  v_canonical := jsonb_build_object(
    'table', p_table_name,
    'record_id', p_record_id,
    'action', p_action,
    'before', v_before,
    'after', v_after,
    'user_id', coalesce(p_user_id, auth.uid()),
    'at', now()
  )::text;

  SELECT h.log_hash, h.checksum INTO v_log_hash, v_checksum
    FROM private.audit_compute_hashes(v_prev_hash, v_canonical) h;

  INSERT INTO public.audit_log (
    table_name, record_id, action,
    old_data, new_data,
    payload_before, payload_after, field_changes,
    performed_by, user_id, original_user_id,
    session_id, device_fingerprint,
    ip_address, source_ip, user_agent, geo_location,
    request_correlation_id,
    module, severity_level, record_count, resource_label,
    log_hash, prev_log_hash, checksum
  ) VALUES (
    p_table_name, p_record_id, p_action,
    v_before, v_after,
    v_before, v_after, v_changes,
    coalesce(p_user_id, auth.uid()), coalesce(p_user_id, auth.uid()), p_original_user_id,
    nullif(v_sess, ''), nullif(v_fp, ''),
    CASE
      WHEN p_source_ip IS NOT NULL THEN host(p_source_ip)
      WHEN v_ip_txt <> '' THEN split_part(v_ip_txt, '/', 1)
      ELSE NULL
    END,
    CASE
      WHEN p_source_ip IS NOT NULL THEN p_source_ip
      WHEN v_ip_txt <> '' THEN v_ip_txt::inet
      ELSE NULL
    END,
    nullif(v_ua, ''), p_geo_location,
    v_corr,
    v_module, v_severity, p_record_count, p_resource_label,
    v_log_hash, v_prev_hash, v_checksum
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Unified DB trigger (replaces fn_audit_trigger + private.audit_trigger behavior)
CREATE OR REPLACE FUNCTION private.audit_trigger()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_record_id uuid;
  v_before    jsonb;
  v_after     jsonb;
BEGIN
  IF TG_TABLE_NAME = 'audit_log' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_record_id := OLD.id;
    v_before := to_jsonb(OLD);
    v_after := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    v_record_id := NEW.id;
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
  ELSE
    v_record_id := NEW.id;
    v_before := NULL;
    v_after := to_jsonb(NEW);
  END IF;

  PERFORM private.insert_audit_event(
    TG_TABLE_NAME,
    v_record_id,
    TG_OP::public.audit_action,
    v_before,
    v_after,
    auth.uid(),
    NULL,
    NULL, NULL,
    NULL, NULL, NULL,
    NULL,
    NULL, NULL,
    NULL,
    NULL
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Legacy name: same implementation as private.audit_trigger (must not call trigger fn directly).
CREATE OR REPLACE FUNCTION public.fn_audit_trigger()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_record_id uuid;
  v_before    jsonb;
  v_after     jsonb;
BEGIN
  IF TG_TABLE_NAME = 'audit_log' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_record_id := OLD.id;
    v_before := to_jsonb(OLD);
    v_after := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    v_record_id := NEW.id;
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
  ELSE
    v_record_id := NEW.id;
    v_before := NULL;
    v_after := to_jsonb(NEW);
  END IF;

  PERFORM private.insert_audit_event(
    TG_TABLE_NAME, v_record_id, TG_OP::public.audit_action,
    v_before, v_after, auth.uid(),
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
  );

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Set per-transaction audit context (read by insert_audit_event / triggers)
CREATE OR REPLACE FUNCTION public.set_audit_session_context(
  p_session_id         text DEFAULT NULL,
  p_correlation_id     uuid DEFAULT NULL,
  p_device_fingerprint text DEFAULT NULL,
  p_user_agent         text DEFAULT NULL,
  p_source_ip          text DEFAULT NULL,
  p_original_user_id   uuid DEFAULT NULL
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  IF p_session_id IS NOT NULL THEN
    PERFORM set_config('audit.session_id', p_session_id, true);
  END IF;
  IF p_correlation_id IS NOT NULL THEN
    PERFORM set_config('audit.correlation_id', p_correlation_id::text, true);
  END IF;
  IF p_device_fingerprint IS NOT NULL THEN
    PERFORM set_config('audit.device_fingerprint', p_device_fingerprint, true);
  END IF;
  IF p_user_agent IS NOT NULL THEN
    PERFORM set_config('audit.user_agent', p_user_agent, true);
  END IF;
  IF p_source_ip IS NOT NULL THEN
    PERFORM set_config('audit.source_ip', p_source_ip, true);
  END IF;
  IF p_original_user_id IS NOT NULL THEN
    PERFORM set_config('audit.original_user_id', p_original_user_id::text, true);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_audit_session_context FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_audit_session_context FROM anon;
GRANT EXECUTE ON FUNCTION public.set_audit_session_context TO authenticated;

-- Client / app-layer events (LOGIN, EXPORT, READ with context)
CREATE OR REPLACE FUNCTION public.append_audit_event(
  p_action            public.audit_action,
  p_table_name        text DEFAULT 'application',
  p_record_id         uuid DEFAULT gen_random_uuid(),
  p_payload_before    jsonb DEFAULT NULL,
  p_payload_after     jsonb DEFAULT NULL,
  p_module            public.audit_module DEFAULT NULL,
  p_severity          public.audit_severity DEFAULT NULL,
  p_record_count      integer DEFAULT NULL,
  p_resource_label    text DEFAULT NULL,
  p_session_id        text DEFAULT NULL,
  p_device_fingerprint text DEFAULT NULL,
  p_source_ip         text DEFAULT NULL,
  p_user_agent        text DEFAULT NULL,
  p_geo_location      jsonb DEFAULT NULL,
  p_correlation_id    uuid DEFAULT NULL,
  p_original_user_id  uuid DEFAULT NULL
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
DECLARE
  v_ip inet;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  BEGIN
    v_ip := NULLIF(trim(p_source_ip), '')::inet;
  EXCEPTION WHEN OTHERS THEN
    v_ip := NULL;
  END;

  RETURN private.insert_audit_event(
    p_table_name,
    p_record_id,
    p_action,
    p_payload_before,
    p_payload_after,
    auth.uid(),
    p_original_user_id,
    p_session_id,
    p_device_fingerprint,
    v_ip,
    p_user_agent,
    p_geo_location,
    p_correlation_id,
    p_module,
    p_severity,
    p_record_count,
    p_resource_label
  );
END;
$$;

REVOKE ALL ON FUNCTION public.append_audit_event FROM PUBLIC;
REVOKE ALL ON FUNCTION public.append_audit_event FROM anon;
GRANT EXECUTE ON FUNCTION public.append_audit_event TO authenticated;

-- Re-attach triggers to unified function (idempotent)
DO $$
DECLARE
  _tables text[] := ARRAY[
    'daily_collections','due_collections','cashbook_entries',
    'invoice_payments','invoice_payment_lines','invoices','customers',
    'expenses','receivables','payables','employees','payroll_runs',
    'payroll_run_items','assets','transfers','forex_rates',
    'custody_submissions','custody_balances','ssp_exchanges',
    'petty_cash_floats','notifications','profiles','accounts',
    'journal_entries','journal_lines'
  ];
  _t text;
BEGIN
  FOREACH _t IN ARRAY _tables LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS audit ON %I;
       DROP TRIGGER IF EXISTS trg_audit_%I ON %I;
       CREATE TRIGGER trg_audit_%I
       AFTER INSERT OR UPDATE OR DELETE ON %I
       FOR EACH ROW EXECUTE FUNCTION private.audit_trigger()',
      _t, _t, _t, _t, _t
    );
  END LOOP;
END;
$$;
