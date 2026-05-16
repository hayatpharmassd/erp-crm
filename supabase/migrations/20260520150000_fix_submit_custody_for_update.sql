-- Fix: PostgreSQL forbids FOR UPDATE with aggregate functions.
-- Lock the custody_balances rows in a CTE first, then aggregate from it.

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

  -- Lock the rows first (no aggregate in the FOR UPDATE query), then sum separately.
  WITH locked AS (
    SELECT balance, currency
      FROM custody_balances
     WHERE profile_id = from_id
       FOR UPDATE
  )
  SELECT COALESCE(SUM(balance) FILTER (WHERE currency = 'USD'), 0),
         COALESCE(SUM(balance) FILTER (WHERE currency = 'SSP'), 0)
    INTO v_bal_usd, v_bal_ssp
    FROM locked;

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
