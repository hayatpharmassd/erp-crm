-- Supabase linter 0029: move SECURITY DEFINER bodies to `private`, expose thin
-- SECURITY INVOKER wrappers in `public` (PostgREST RPC surface). Callers unchanged.
-- `private` is not in PostgREST API schemas (config.toml); definer logic stays off the wire.

GRANT USAGE ON SCHEMA private TO authenticated;

CREATE OR REPLACE FUNCTION private.post_manual_journal(
  p_date         date,
  p_period_month text,
  p_source_type  text,
  p_memo         text,
  p_lines        jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _role     text;
  _entry_id uuid;
  _line     jsonb;
  _total_dr numeric := 0;
  _total_cr numeric := 0;
  _desc     text;
BEGIN
  _role := get_app_role()::text;
  IF _role NOT IN ('accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  FOR _line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    _total_dr := _total_dr + COALESCE((_line->>'debit')::numeric,  0);
    _total_cr := _total_cr + COALESCE((_line->>'credit')::numeric, 0);
  END LOOP;

  IF ABS(_total_dr - _total_cr) > 0.01 THEN
    RAISE EXCEPTION 'Journal does not balance: debits=% credits=%', _total_dr, _total_cr;
  END IF;

  -- description is the required legacy field; memo is the human note
  _desc := initcap(replace(p_source_type, '_', ' ')) ||
           CASE WHEN p_memo IS NOT NULL AND p_memo <> '' THEN ': ' || p_memo ELSE '' END;

  INSERT INTO journal_entries (transaction_date, source_type, description, memo, period_month, created_by)
  VALUES (p_date, p_source_type, _desc, p_memo, p_period_month, auth.uid())
  RETURNING id INTO _entry_id;

  FOR _line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    INSERT INTO journal_lines (journal_entry_id, account_id, description, debit, credit, currency)
    VALUES (
      _entry_id,
      (_line->>'account_id')::uuid,
      _line->>'description',
      COALESCE((_line->>'debit')::numeric,  0),
      COALESCE((_line->>'credit')::numeric, 0),
      COALESCE(_line->>'currency', 'USD')
    );
  END LOOP;

  RETURN _entry_id;
END;
$$;

REVOKE ALL ON FUNCTION private.post_manual_journal(date, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.post_manual_journal(date, text, text, text, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION private.post_manual_journal(date, text, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.post_manual_journal(p_date date, p_period_month text, p_source_type text, p_memo text, p_lines jsonb)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.post_manual_journal($1,$2,$3,$4,$5);
END;
$$;

REVOKE ALL ON FUNCTION public.post_manual_journal(date, text, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_manual_journal(date, text, text, text, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.post_manual_journal(date, text, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION private.set_my_username(p_username text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v        text := NULLIF(btrim(COALESCE(p_username, '')), '');
  updated  int;
  uid      uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF v IS NOT NULL AND v !~ '^[a-zA-Z0-9._-]{3,32}$' THEN
    RAISE EXCEPTION 'Invalid username format (use 3–32 characters: letters, numbers, and . _ -)'
      USING ERRCODE = '23514';
  END IF;

  IF v IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id IS DISTINCT FROM uid
      AND p.username IS NOT NULL
      AND btrim(p.username) <> ''
      AND lower(p.username) = lower(v)
  ) THEN
    RAISE EXCEPTION 'That username is already taken'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.profiles
  SET username = v
  WHERE id = uid;

  GET DIAGNOSTICS updated = ROW_COUNT;
  IF updated = 0 THEN
    RAISE EXCEPTION 'No profile row was updated. Ensure you are signed in and your account has a profile.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.set_my_username(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.set_my_username(text) FROM anon;
GRANT EXECUTE ON FUNCTION private.set_my_username(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_my_username(p_username text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.set_my_username($1);
END;
$$;

REVOKE ALL ON FUNCTION public.set_my_username(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_my_username(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_my_username(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.set_app_lock_pin(p_pin text)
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


CREATE OR REPLACE FUNCTION public.set_app_lock_pin(p_pin text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.set_app_lock_pin($1);
END;
$$;

REVOKE ALL ON FUNCTION private.set_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.set_app_lock_pin(text) FROM anon;
GRANT EXECUTE ON FUNCTION private.set_app_lock_pin(text) TO authenticated;
REVOKE ALL ON FUNCTION public.set_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_app_lock_pin(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_app_lock_pin(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.change_app_lock_pin(p_old_pin text, p_new_pin text)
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


CREATE OR REPLACE FUNCTION public.change_app_lock_pin(p_old_pin text, p_new_pin text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.change_app_lock_pin($1,$2);
END;
$$;

REVOKE ALL ON FUNCTION private.change_app_lock_pin(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.change_app_lock_pin(text, text) FROM anon;
GRANT EXECUTE ON FUNCTION private.change_app_lock_pin(text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.change_app_lock_pin(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.change_app_lock_pin(text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.change_app_lock_pin(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION private.verify_app_lock_pin(p_pin text)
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


CREATE OR REPLACE FUNCTION public.verify_app_lock_pin(p_pin text)
  RETURNS boolean
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.verify_app_lock_pin($1);
END;
$$;

REVOKE ALL ON FUNCTION private.verify_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.verify_app_lock_pin(text) FROM anon;
GRANT EXECUTE ON FUNCTION private.verify_app_lock_pin(text) TO authenticated;
REVOKE ALL ON FUNCTION public.verify_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.verify_app_lock_pin(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.verify_app_lock_pin(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.clear_app_lock_pin(p_current_pin text)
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


CREATE OR REPLACE FUNCTION public.clear_app_lock_pin(p_current_pin text)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.clear_app_lock_pin($1);
END;
$$;

REVOKE ALL ON FUNCTION private.clear_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.clear_app_lock_pin(text) FROM anon;
GRANT EXECUTE ON FUNCTION private.clear_app_lock_pin(text) TO authenticated;
REVOKE ALL ON FUNCTION public.clear_app_lock_pin(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.clear_app_lock_pin(text) FROM anon;
GRANT EXECUTE ON FUNCTION public.clear_app_lock_pin(text) TO authenticated;

CREATE OR REPLACE FUNCTION private.apply_invoice_payment(
  p_payment_date     date,
  p_collected_by     uuid,
  p_collector_name   text,
  p_total_amount_usd numeric,
  p_total_amount_ssp numeric,
  p_notes            text,
  p_wm_month_sheet   text,
  p_lines            jsonb
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role           app_role;
  v_payment_id     uuid;
  v_line           jsonb;
  v_invoice_id     uuid;
  v_amount         numeric;
  v_currency       text;
  v_new_total_paid numeric;
  v_total_amount   numeric;
  v_bal_next       numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager','accounting_assistant','accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot record invoice payments', v_role;
  END IF;

  IF (p_total_amount_usd + p_total_amount_ssp) <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  -- Insert payment header (confirmed immediately since this function is the authority)
  INSERT INTO invoice_payments (
    payment_date, collected_by, collector_name,
    total_amount_usd, total_amount_ssp,
    notes, wm_month_sheet, status
  ) VALUES (
    p_payment_date,
    p_collected_by,
    p_collector_name,
    p_total_amount_usd,
    p_total_amount_ssp,
    p_notes,
    p_wm_month_sheet,
    'confirmed'
  ) RETURNING id INTO v_payment_id;

  -- Process each payment line
  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_invoice_id := (v_line->>'invoice_id')::uuid;
    v_amount     := (v_line->>'amount_applied')::numeric;
    v_currency   := COALESCE(v_line->>'currency', 'USD');

    IF v_amount <= 0 THEN CONTINUE; END IF;

    INSERT INTO invoice_payment_lines (
      payment_id, invoice_id, amount_applied, currency
    ) VALUES (v_payment_id, v_invoice_id, v_amount, v_currency);

    -- Apply to invoice
    UPDATE invoices
       SET total_paid = total_paid + v_amount,
           updated_at = now()
     WHERE id = v_invoice_id
    RETURNING total_paid, total_amount
      INTO v_new_total_paid, v_total_amount;

    UPDATE invoices
       SET payment_status = CASE
             WHEN v_new_total_paid >= v_total_amount THEN 'paid'
             WHEN v_new_total_paid > 0               THEN 'partial'
             ELSE 'due'
           END
     WHERE id = v_invoice_id;
  END LOOP;

  -- Cashbook: cash_usd IN + due_usd OUT
  IF p_total_amount_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', p_payment_date, p_total_amount_usd, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due invoice payment',
      p_total_amount_usd, 0, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );

    SELECT get_next_ledger_balance('due_usd', p_payment_date, 0, p_total_amount_usd)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'due_usd', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due payment settled',
      0, p_total_amount_usd, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );
  END IF;

  -- Cashbook: cash_ssp IN + due_ssp OUT
  IF p_total_amount_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', p_payment_date, p_total_amount_ssp, 0)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due invoice payment (SSP)',
      p_total_amount_ssp, 0, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );

    SELECT get_next_ledger_balance('due_ssp', p_payment_date, 0, p_total_amount_ssp)
      INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description, amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'due_ssp', p_payment_date,
      COALESCE(p_collector_name, 'Customer') || ' — due payment settled (SSP)',
      0, p_total_amount_ssp, v_bal_next,
      'invoice', v_payment_id, p_collected_by
    );
  END IF;

  RETURN v_payment_id;
END;
$$;

REVOKE ALL ON FUNCTION private.apply_invoice_payment(date, uuid, text, numeric, numeric, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.apply_invoice_payment(date, uuid, text, numeric, numeric, text, text, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION private.apply_invoice_payment(date, uuid, text, numeric, numeric, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_invoice_payment(p_payment_date date, p_collected_by uuid, p_collector_name text, p_total_amount_usd numeric, p_total_amount_ssp numeric, p_notes text, p_wm_month_sheet text, p_lines jsonb)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.apply_invoice_payment($1,$2,$3,$4,$5,$6,$7,$8);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_invoice_payment(date, uuid, text, numeric, numeric, text, text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_invoice_payment(date, uuid, text, numeric, numeric, text, text, jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.apply_invoice_payment(date, uuid, text, numeric, numeric, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION private.import_erp_invoices(data jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role           app_role;
  v_item           jsonb;
  v_customer_id    uuid;
  v_invoice_number text;
  v_payment_status text;
  v_imported       int := 0;
  v_skipped        int := 0;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant','accountant','admin') THEN
    RAISE EXCEPTION 'Permission denied: only accounting roles can import invoices';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(data) LOOP
    v_invoice_number := TRIM(COALESCE(v_item->>'invoice_number',''));

    IF v_invoice_number = '' THEN CONTINUE; END IF;

    IF EXISTS (SELECT 1 FROM invoices WHERE invoice_number = v_invoice_number) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    -- Find or create customer
    SELECT id INTO v_customer_id
      FROM customers
     WHERE name = TRIM(COALESCE(v_item->>'customer_name',''))
       AND COALESCE(contact_number,'') =
           COALESCE(NULLIF(TRIM(COALESCE(v_item->>'contact_number','')), ''), '')
     LIMIT 1;

    IF v_customer_id IS NULL THEN
      INSERT INTO customers (name, contact_number, location, customer_type)
      VALUES (
        TRIM(COALESCE(v_item->>'customer_name','Unknown')),
        NULLIF(TRIM(COALESCE(v_item->>'contact_number','')), ''),
        NULLIF(TRIM(COALESCE(v_item->>'location','')),       ''),
        'retail'
      )
      RETURNING id INTO v_customer_id;
    END IF;

    v_payment_status := CASE LOWER(COALESCE(TRIM(v_item->>'payment_status'),'due'))
      WHEN 'due'     THEN 'due'
      WHEN 'partial' THEN 'partial'
      WHEN 'paid'    THEN 'paid'
      ELSE 'due'
    END;

    INSERT INTO invoices (
      customer_id, invoice_number, invoice_date,
      total_amount, total_paid, payment_status,
      location, source, erp_invoice_id, created_by
    ) VALUES (
      v_customer_id,
      v_invoice_number,
      (v_item->>'invoice_date')::date,
      COALESCE((v_item->>'total_amount')::numeric, 0),
      COALESCE((v_item->>'total_paid')::numeric,   0),
      v_payment_status,
      NULLIF(TRIM(COALESCE(v_item->>'location','')), ''),
      'erp_import',
      v_invoice_number,
      auth.uid()
    );

    v_imported := v_imported + 1;
  END LOOP;

  RETURN jsonb_build_object('imported', v_imported, 'skipped', v_skipped);
END;
$$;

REVOKE ALL ON FUNCTION private.import_erp_invoices(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.import_erp_invoices(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION private.import_erp_invoices(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.import_erp_invoices(data jsonb)
  RETURNS jsonb
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.import_erp_invoices($1);
END;
$$;

REVOKE ALL ON FUNCTION public.import_erp_invoices(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.import_erp_invoices(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.import_erp_invoices(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION private.receive_cash_from_erp(
  p_profile_id       uuid,
  p_amount_usd       numeric,
  p_amount_ssp       numeric,
  p_collection_date  date,
  p_forex_rate       numeric DEFAULT 1,
  p_skip_cashbook    boolean DEFAULT false
)
  RETURNS numeric
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role        app_role;
  v_new_balance numeric := 0;
  v_bal_next    numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF p_amount_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'USD', p_amount_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_usd,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

    IF NOT p_skip_cashbook THEN
      SELECT get_next_ledger_balance('cash_usd', p_collection_date, p_amount_usd, 0) INTO v_bal_next;
      INSERT INTO cashbook_entries (
        ledger_type, date, description,
        amount_in, amount_out, balance,
        source, created_by
      ) VALUES (
        'cash_usd', p_collection_date, 'Cash received from ERP/sales',
        p_amount_usd, 0, v_bal_next,
        'custody', auth.uid()
      );
    END IF;
  END IF;

  IF p_amount_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (p_profile_id, 'SSP', p_amount_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + p_amount_ssp,
                   last_updated = now()
      RETURNING balance INTO v_new_balance;

    IF NOT p_skip_cashbook THEN
      SELECT get_next_ledger_balance('cash_ssp', p_collection_date, p_amount_ssp, 0) INTO v_bal_next;
      INSERT INTO cashbook_entries (
        ledger_type, date, description,
        amount_in, amount_out, balance,
        forex_rate_used,
        source, created_by
      ) VALUES (
        'cash_ssp', p_collection_date, 'Cash received from ERP/sales (SSP)',
        p_amount_ssp, 0, v_bal_next,
        p_forex_rate,
        'custody', auth.uid()
      );
    END IF;
  END IF;

  SELECT COALESCE(SUM(
    CASE WHEN currency = 'USD' THEN balance
         ELSE balance / NULLIF(p_forex_rate, 0)
    END), 0)
    INTO v_new_balance
    FROM custody_balances
   WHERE profile_id = p_profile_id;

  RETURN v_new_balance;
END;
$$;

REVOKE ALL ON FUNCTION private.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION private.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.receive_cash_from_erp(p_profile_id uuid, p_amount_usd numeric, p_amount_ssp numeric, p_collection_date date, p_forex_rate numeric DEFAULT 1, p_skip_cashbook boolean DEFAULT false)
  RETURNS numeric
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.receive_cash_from_erp($1,$2,$3,$4,$5,$6);
END;
$$;

REVOKE ALL ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.receive_cash_from_erp(uuid, numeric, numeric, date, numeric, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION private.submit_custody(
  from_id      uuid,
  to_id        uuid,
  amount_usd   numeric,
  amount_ssp   numeric,
  expected_usd numeric,
  expected_ssp numeric,
  p_notes      text DEFAULT NULL
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role     app_role;
  v_sub_id   uuid;
  v_bal_usd  numeric := 0;
  v_bal_ssp  numeric := 0;
  v_bal_next numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('wholesale_manager', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT COALESCE(SUM(balance) FILTER (WHERE currency = 'USD'), 0),
         COALESCE(SUM(balance) FILTER (WHERE currency = 'SSP'), 0)
    INTO v_bal_usd, v_bal_ssp
    FROM custody_balances
   WHERE profile_id = from_id
     FOR UPDATE;

  IF amount_usd > v_bal_usd THEN
    RAISE EXCEPTION 'Insufficient USD custody balance (have %, submitting %)', v_bal_usd, amount_usd;
  END IF;
  IF amount_ssp > v_bal_ssp THEN
    RAISE EXCEPTION 'Insufficient SSP custody balance (have %, submitting %)', v_bal_ssp, amount_ssp;
  END IF;

  IF amount_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (from_id, 'USD', -amount_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance - amount_usd,
                   last_updated = now();
  END IF;

  IF amount_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (from_id, 'SSP', -amount_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance - amount_ssp,
                   last_updated = now();
  END IF;

  INSERT INTO custody_submissions (
    from_profile_id, to_profile_id,
    amount_usd, amount_ssp,
    expected_usd, expected_ssp,
    notes
  ) VALUES (
    from_id, to_id,
    amount_usd, amount_ssp,
    expected_usd, expected_ssp,
    p_notes
  )
  RETURNING id INTO v_sub_id;

  IF amount_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, 0, amount_usd) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', CURRENT_DATE, 'Cash submission to AA',
      0, amount_usd, v_bal_next,
      'custody', v_sub_id, auth.uid()
    );
  END IF;

  IF amount_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, 0, amount_ssp) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', CURRENT_DATE, 'Cash submission to AA (SSP)',
      0, amount_ssp, v_bal_next,
      'custody', v_sub_id, auth.uid()
    );
  END IF;

  RETURN v_sub_id;
END;
$$;

REVOKE ALL ON FUNCTION private.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) FROM anon;
GRANT EXECUTE ON FUNCTION private.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_custody(from_id uuid, to_id uuid, amount_usd numeric, amount_ssp numeric, expected_usd numeric, expected_ssp numeric, p_notes text DEFAULT NULL)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.submit_custody($1,$2,$3,$4,$5,$6,$7);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_custody(uuid, uuid, numeric, numeric, numeric, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION private.confirm_custody(
  submission_id      uuid,
  confirmed_by_id    uuid,
  actual_usd         numeric,
  actual_ssp         numeric,
  p_discrepancy_note text DEFAULT NULL
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role     app_role;
  v_sub      custody_submissions%ROWTYPE;
  v_status   text;
  v_bal_next numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT * INTO v_sub FROM custody_submissions WHERE id = submission_id FOR UPDATE;

  IF v_sub.id IS NULL THEN
    RAISE EXCEPTION 'Custody submission % not found', submission_id;
  END IF;
  IF v_sub.status <> 'pending' THEN
    RAISE EXCEPTION 'Submission is already %', v_sub.status;
  END IF;

  v_status := CASE
    WHEN actual_usd = v_sub.amount_usd AND actual_ssp = v_sub.amount_ssp THEN 'confirmed'
    ELSE 'discrepancy'
  END;

  UPDATE custody_submissions
     SET status           = v_status,
         confirmed_at     = now(),
         confirmed_by     = confirmed_by_id,
         discrepancy_note = p_discrepancy_note
   WHERE id = submission_id;

  IF actual_usd > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (v_sub.to_profile_id, 'USD', actual_usd)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + actual_usd,
                   last_updated = now();
  END IF;

  IF actual_ssp > 0 THEN
    INSERT INTO custody_balances (profile_id, currency, balance)
      VALUES (v_sub.to_profile_id, 'SSP', actual_ssp)
      ON CONFLICT (profile_id, currency)
      DO UPDATE SET balance = custody_balances.balance + actual_ssp,
                   last_updated = now();
  END IF;

  IF actual_usd > 0 THEN
    SELECT get_next_ledger_balance('cash_usd', CURRENT_DATE, actual_usd, 0) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_usd', CURRENT_DATE, 'Cash received from WM',
      actual_usd, 0, v_bal_next,
      'custody', submission_id, auth.uid()
    );
  END IF;

  IF actual_ssp > 0 THEN
    SELECT get_next_ledger_balance('cash_ssp', CURRENT_DATE, actual_ssp, 0) INTO v_bal_next;
    INSERT INTO cashbook_entries (
      ledger_type, date, description,
      amount_in, amount_out, balance,
      source, source_id, created_by
    ) VALUES (
      'cash_ssp', CURRENT_DATE, 'Cash received from WM (SSP)',
      actual_ssp, 0, v_bal_next,
      'custody', submission_id, auth.uid()
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.confirm_custody(uuid, uuid, numeric, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.confirm_custody(uuid, uuid, numeric, numeric, text) FROM anon;
GRANT EXECUTE ON FUNCTION private.confirm_custody(uuid, uuid, numeric, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_custody(submission_id uuid, confirmed_by_id uuid, actual_usd numeric, actual_ssp numeric, p_discrepancy_note text DEFAULT NULL)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  PERFORM private.confirm_custody($1,$2,$3,$4,$5);
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_custody(uuid, uuid, numeric, numeric, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirm_custody(uuid, uuid, numeric, numeric, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.confirm_custody(uuid, uuid, numeric, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION private.run_payroll(
  month_label text,
  run_by_id   uuid
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role            app_role;
  v_run_id          uuid;
  v_payroll_acct_id uuid;
  v_total_usd       numeric := 0;
  v_total_ssp       numeric := 0;
  v_emp             public.employees%ROWTYPE;
  v_net_usd         numeric;
  v_net_ssp         numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  SELECT id INTO v_payroll_acct_id
    FROM public.accounts
   WHERE name = 'Payroll Account' AND is_system = true
   LIMIT 1;

  IF v_payroll_acct_id IS NULL THEN
    RAISE EXCEPTION 'System account "Payroll Account" not found';
  END IF;

  INSERT INTO public.payroll_runs (month_label, status, run_by, total_amount_usd, total_amount_ssp)
  VALUES (month_label, 'draft', run_by_id, 0, 0)
  RETURNING id INTO v_run_id;

  FOR v_emp IN SELECT * FROM public.employees WHERE is_active = true LOOP
    v_net_usd := CASE WHEN v_emp.currency = 'USD' THEN v_emp.salary_usd ELSE 0 END;
    v_net_ssp := CASE WHEN v_emp.currency = 'SSP' THEN v_emp.salary_ssp ELSE 0 END;

    INSERT INTO public.payroll_run_items (
      payroll_run_id, employee_id,
      salary_usd, salary_ssp,
      deductions,
      net_pay_usd, net_pay_ssp,
      currency
    ) VALUES (
      v_run_id, v_emp.id,
      v_emp.salary_usd, v_emp.salary_ssp,
      0,
      v_net_usd, v_net_ssp,
      v_emp.currency
    );

    v_total_usd := v_total_usd + v_net_usd;
    v_total_ssp := v_total_ssp + v_net_ssp;
  END LOOP;

  UPDATE public.payroll_runs
     SET total_amount_usd = v_total_usd,
         total_amount_ssp = v_total_ssp
   WHERE id = v_run_id;

  IF v_total_usd > 0 THEN
    UPDATE public.accounts SET balance = balance - v_total_usd WHERE id = v_payroll_acct_id;
  END IF;

  RETURN v_run_id;
END;
$$;

REVOKE ALL ON FUNCTION private.run_payroll(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.run_payroll(text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION private.run_payroll(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.run_payroll(month_label text, run_by_id uuid)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.run_payroll($1,$2);
END;
$$;

REVOKE ALL ON FUNCTION public.run_payroll(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_payroll(text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.run_payroll(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.transfer_funds(
  from_id  uuid,
  to_id    uuid,
  amount   numeric,
  currency text,
  rate     numeric DEFAULT 1
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role    app_role;
  v_from    public.accounts%ROWTYPE;
  v_to      public.accounts%ROWTYPE;
  v_to_amt  numeric;
  v_xfer_id uuid;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF amount <= 0 THEN
    RAISE EXCEPTION 'Transfer amount must be positive';
  END IF;
  IF from_id = to_id THEN
    RAISE EXCEPTION 'Source and destination accounts must differ';
  END IF;

  IF from_id < to_id THEN
    SELECT * INTO v_from FROM public.accounts WHERE id = from_id FOR UPDATE;
    SELECT * INTO v_to   FROM public.accounts WHERE id = to_id   FOR UPDATE;
  ELSE
    SELECT * INTO v_to   FROM public.accounts WHERE id = to_id   FOR UPDATE;
    SELECT * INTO v_from FROM public.accounts WHERE id = from_id FOR UPDATE;
  END IF;

  IF v_from.id IS NULL THEN RAISE EXCEPTION 'Source account % not found', from_id; END IF;
  IF v_to.id   IS NULL THEN RAISE EXCEPTION 'Destination account % not found', to_id; END IF;

  v_to_amt := CASE
    WHEN v_from.currency = 'USD' AND v_to.currency = 'SSP' THEN amount * rate
    WHEN v_from.currency = 'SSP' AND v_to.currency = 'USD' THEN amount / NULLIF(rate, 0)
    ELSE amount
  END;

  UPDATE public.accounts SET balance = balance - amount   WHERE id = from_id;
  UPDATE public.accounts SET balance = balance + v_to_amt WHERE id = to_id;

  INSERT INTO public.transfers (
    from_account_id, to_account_id, amount, currency,
    exchange_rate_used, created_by
  ) VALUES (
    from_id, to_id, amount, currency::public.currency,
    CASE WHEN v_from.currency <> v_to.currency THEN rate ELSE NULL END,
    auth.uid()
  )
  RETURNING id INTO v_xfer_id;

  RETURN v_xfer_id;
END;
$$;

REVOKE ALL ON FUNCTION private.transfer_funds(uuid, uuid, numeric, text, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.transfer_funds(uuid, uuid, numeric, text, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION private.transfer_funds(uuid, uuid, numeric, text, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.transfer_funds(from_id uuid, to_id uuid, amount numeric, currency text, rate numeric DEFAULT 1)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.transfer_funds($1,$2,$3,$4,$5);
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.transfer_funds(uuid, uuid, numeric, text, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION private.perform_ssp_exchange(
  p_ssp_amount    numeric,
  p_exchange_rate numeric,
  p_usd_received  numeric,
  p_daily_rate    numeric  DEFAULT NULL,
  p_forex_bureau  text     DEFAULT NULL,
  p_notes         text     DEFAULT NULL,
  p_date          date     DEFAULT CURRENT_DATE
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role        app_role;
  v_profile_id  uuid := auth.uid();
  v_exchange_id uuid;
  v_profit_loss numeric := NULL;
  v_bal_next    numeric;
  v_ssp_bal     numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = v_profile_id;
  IF v_role NOT IN ('accounting_assistant', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF p_daily_rate IS NOT NULL AND p_daily_rate > 0 THEN
    v_profit_loss := p_usd_received - (p_ssp_amount / p_daily_rate);
  END IF;

  SELECT balance INTO v_ssp_bal
    FROM custody_balances
   WHERE profile_id = v_profile_id AND currency = 'SSP'
     FOR UPDATE;

  IF v_ssp_bal IS NULL THEN
    RAISE EXCEPTION 'No SSP custody balance found';
  END IF;
  IF v_ssp_bal < p_ssp_amount THEN
    RAISE EXCEPTION 'Insufficient SSP balance (have %, need %)', v_ssp_bal, p_ssp_amount;
  END IF;

  UPDATE custody_balances
     SET balance = balance - p_ssp_amount, last_updated = now()
   WHERE profile_id = v_profile_id AND currency = 'SSP';

  INSERT INTO custody_balances (profile_id, currency, balance)
    VALUES (v_profile_id, 'USD', p_usd_received)
    ON CONFLICT (profile_id, currency)
    DO UPDATE SET balance = custody_balances.balance + p_usd_received,
                 last_updated = now();

  SELECT get_next_ledger_balance('cash_ssp', p_date, 0, p_ssp_amount) INTO v_bal_next;
  INSERT INTO cashbook_entries (
    ledger_type, date, description, amount_in, amount_out, balance, source, created_by
  ) VALUES (
    'cash_ssp', p_date,
    'SSP exchanged at bureau' || COALESCE(' -- ' || p_forex_bureau, ''),
    0, p_ssp_amount, v_bal_next, 'ssp_exchange', v_profile_id
  );

  SELECT get_next_ledger_balance('cash_usd', p_date, p_usd_received, 0) INTO v_bal_next;
  INSERT INTO cashbook_entries (
    ledger_type, date, description, amount_in, amount_out, balance, source, created_by
  ) VALUES (
    'cash_usd', p_date,
    'USD from SSP exchange' || COALESCE(' -- ' || p_forex_bureau, ''),
    p_usd_received, 0, v_bal_next, 'ssp_exchange', v_profile_id
  );

  INSERT INTO ssp_exchanges (
    profile_id, ssp_amount, exchange_rate, usd_received,
    profit_loss_usd, forex_bureau, notes, date
  ) VALUES (
    v_profile_id, p_ssp_amount, p_exchange_rate, p_usd_received,
    v_profit_loss, p_forex_bureau, p_notes, p_date
  ) RETURNING id INTO v_exchange_id;

  INSERT INTO audit_log (table_name, record_id, action, new_data, performed_by)
    VALUES ('ssp_exchanges', v_exchange_id, 'INSERT',
            jsonb_build_object(
              'ssp_amount',      p_ssp_amount,
              'exchange_rate',   p_exchange_rate,
              'usd_received',    p_usd_received,
              'profit_loss_usd', v_profit_loss
            ),
            v_profile_id);

  RETURN v_exchange_id;
END;
$$;

REVOKE ALL ON FUNCTION private.perform_ssp_exchange(numeric, numeric, numeric, numeric, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.perform_ssp_exchange(numeric, numeric, numeric, numeric, text, text, date) FROM anon;
GRANT EXECUTE ON FUNCTION private.perform_ssp_exchange(numeric, numeric, numeric, numeric, text, text, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.perform_ssp_exchange(p_ssp_amount numeric, p_exchange_rate numeric, p_usd_received numeric, p_daily_rate numeric DEFAULT NULL, p_forex_bureau text DEFAULT NULL, p_notes text DEFAULT NULL, p_date date DEFAULT CURRENT_DATE)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.perform_ssp_exchange($1,$2,$3,$4,$5,$6,$7);
END;
$$;

REVOKE ALL ON FUNCTION public.perform_ssp_exchange(numeric, numeric, numeric, numeric, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.perform_ssp_exchange(numeric, numeric, numeric, numeric, text, text, date) FROM anon;
GRANT EXECUTE ON FUNCTION public.perform_ssp_exchange(numeric, numeric, numeric, numeric, text, text, date) TO authenticated;

CREATE OR REPLACE FUNCTION private.perform_correction(
  p_original_id           uuid,
  p_corrected_amount_in   numeric,
  p_corrected_amount_out  numeric,
  p_corrected_description text,
  p_correction_reason     text
)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS $$
DECLARE
  v_role     app_role;
  v_original cashbook_entries;
  v_new_id   uuid;
  v_bal_next numeric;
BEGIN
  SELECT app_role INTO v_role FROM profiles WHERE id = auth.uid();
  IF v_role NOT IN ('accountant', 'auditor', 'admin') THEN
    RAISE EXCEPTION 'Permission denied: role % cannot perform this action', v_role;
  END IF;

  IF p_correction_reason IS NULL OR trim(p_correction_reason) = '' THEN
    RAISE EXCEPTION 'Correction reason is required';
  END IF;

  SELECT * INTO v_original FROM cashbook_entries WHERE id = p_original_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Entry not found';
  END IF;

  SELECT get_next_ledger_balance(
    v_original.ledger_type, v_original.date,
    p_corrected_amount_in, p_corrected_amount_out
  ) INTO v_bal_next;

  INSERT INTO cashbook_entries (
    ledger_type, date, description,
    amount_in, amount_out, balance,
    source, source_id, created_by, correction_reason
  ) VALUES (
    v_original.ledger_type,
    v_original.date,
    COALESCE(p_corrected_description, v_original.description),
    p_corrected_amount_in,
    p_corrected_amount_out,
    v_bal_next,
    'correction',
    p_original_id,
    auth.uid(),
    p_correction_reason
  ) RETURNING id INTO v_new_id;

  UPDATE cashbook_entries
     SET corrected = true, correction_reason = p_correction_reason
   WHERE id = p_original_id;

  INSERT INTO audit_log (table_name, record_id, action, old_data, new_data, performed_by)
    VALUES ('cashbook_entries', p_original_id, 'UPDATE',
            jsonb_build_object('corrected', false),
            jsonb_build_object(
              'corrected', true,
              'correction_entry_id', v_new_id,
              'reason', p_correction_reason
            ),
            auth.uid());

  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION private.perform_correction(uuid, numeric, numeric, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.perform_correction(uuid, numeric, numeric, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION private.perform_correction(uuid, numeric, numeric, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.perform_correction(p_original_id uuid, p_corrected_amount_in numeric, p_corrected_amount_out numeric, p_corrected_description text, p_correction_reason text)
  RETURNS uuid
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = public
AS $$
BEGIN
  RETURN private.perform_correction($1,$2,$3,$4,$5);
END;
$$;

REVOKE ALL ON FUNCTION public.perform_correction(uuid, numeric, numeric, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.perform_correction(uuid, numeric, numeric, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.perform_correction(uuid, numeric, numeric, text, text) TO authenticated;
