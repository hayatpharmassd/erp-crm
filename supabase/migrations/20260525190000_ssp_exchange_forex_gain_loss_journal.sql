INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Forex Exchange Gain (USD)', 'revenue', 'USD', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Forex Exchange Gain (USD)' AND is_system = true);

INSERT INTO public.accounts (name, type, currency, is_system)
SELECT 'Forex Exchange Loss (USD)', 'expense', 'USD', true
WHERE NOT EXISTS (SELECT 1 FROM public.accounts WHERE name = 'Forex Exchange Loss (USD)' AND is_system = true);

CREATE OR REPLACE FUNCTION private.perform_ssp_exchange(p_ssp_amount numeric, p_exchange_rate numeric, p_usd_received numeric, p_daily_rate numeric DEFAULT NULL, p_forex_bureau text DEFAULT NULL, p_notes text DEFAULT NULL, p_date date DEFAULT CURRENT_DATE)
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
  v_je_id       uuid;
  v_cash_usd_id uuid;
  v_gain_id     uuid;
  v_loss_id     uuid;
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

  IF v_profit_loss IS NOT NULL AND v_profit_loss <> 0 THEN
    SELECT id INTO v_cash_usd_id FROM accounts WHERE name = 'Cash (USD)' AND is_system = true LIMIT 1;
    SELECT id INTO v_gain_id FROM accounts WHERE name = 'Forex Exchange Gain (USD)' AND is_system = true LIMIT 1;
    SELECT id INTO v_loss_id FROM accounts WHERE name = 'Forex Exchange Loss (USD)' AND is_system = true LIMIT 1;

    INSERT INTO journal_entries (transaction_date, description, source_type, source_id, created_by)
      VALUES (p_date, 'Forex exchange ' || CASE WHEN v_profit_loss > 0 THEN 'gain' ELSE 'loss' END, 'ssp_exchange', v_exchange_id, v_profile_id)
      RETURNING id INTO v_je_id;

    IF v_profit_loss > 0 THEN
      INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
        VALUES (v_je_id, v_cash_usd_id, v_profit_loss, 0, 'Forex gain cash increase', 'USD');
      INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
        VALUES (v_je_id, v_gain_id, 0, v_profit_loss, 'Forex exchange gain', 'USD');
      UPDATE accounts SET balance = balance + v_profit_loss WHERE id IN (v_cash_usd_id, v_gain_id);
    ELSE
      INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
        VALUES (v_je_id, v_loss_id, abs(v_profit_loss), 0, 'Forex exchange loss', 'USD');
      INSERT INTO journal_lines (journal_entry_id, account_id, debit, credit, description, currency)
        VALUES (v_je_id, v_cash_usd_id, 0, abs(v_profit_loss), 'Forex loss cash reduction', 'USD');
      UPDATE accounts SET balance = balance + abs(v_profit_loss) WHERE id = v_loss_id;
      UPDATE accounts SET balance = balance - abs(v_profit_loss) WHERE id = v_cash_usd_id;
    END IF;
  END IF;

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
