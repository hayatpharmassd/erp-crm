-- Sequential GS1 parser (replaces naive regexp on compact element strings) + RPC grant.

CREATE OR REPLACE FUNCTION public.parse_gs1_datamatrix(p_raw text)
  RETURNS jsonb
  LANGUAGE plpgsql
  IMMUTABLE
  SET search_path = public
AS $$
DECLARE
  v text := trim(coalesce(p_raw, ''));
  v_gtin text;
  v_expiry text;
  v_batch text;
  v_serial text;
  pos int := 1;
  len int;
  ai text;
  gs text := chr(29);
  end_pos int;
  chunk text;
BEGIN
  IF v = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'empty');
  END IF;

  -- Human-readable: (01)GTIN(17)YYMMDD(10)LOT(21)SERIAL
  IF v ~ '\(01\)' THEN
    v_gtin := substring(v from '\(01\)(\d{8,14})');
    v_expiry := substring(v from '\(17\)(\d{6})');
    v_batch := nullif(trim(substring(v from '\(10\)([^\(]+)')), '');
    v_serial := nullif(trim(substring(v from '\(21\)([^\(]+)')), '');
  ELSE
  -- Sequential walk: 01+14, 17+6, variable 10/21 with FNC1 boundaries
    len := length(v);
    WHILE pos <= len LOOP
      IF substring(v, pos, 1) = gs THEN
        pos := pos + 1;
        CONTINUE;
      END IF;

      ai := substring(v, pos, 2);
      IF ai !~ '^\d{2}$' OR ai NOT IN ('01', '17', '10', '21') THEN
        pos := pos + 1;
        CONTINUE;
      END IF;

      pos := pos + 2;

      IF ai = '01' THEN
        chunk := substring(v, pos, 14);
        IF chunk !~ '^\d{14}$' THEN
          EXIT;
        END IF;
        v_gtin := chunk;
        pos := pos + 14;
      ELSIF ai = '17' THEN
        chunk := substring(v, pos, 6);
        IF chunk !~ '^\d{6}$' THEN
          EXIT;
        END IF;
        v_expiry := chunk;
        pos := pos + 6;
      ELSIF ai = '10' THEN
        IF substring(v, pos, 2) = '21' THEN
          v_batch := NULL;
        ELSE
        end_pos := pos;
        WHILE end_pos <= len LOOP
          IF substring(v, end_pos, 1) = gs THEN
            EXIT;
          END IF;
          IF end_pos > pos AND (
            substring(v, end_pos, 2) = '21'
            OR (substring(v, end_pos, 2) = '01' AND substring(v, end_pos + 2, 14) ~ '^\d{14}$')
            OR (substring(v, end_pos, 2) = '17' AND substring(v, end_pos + 2, 6) ~ '^\d{6}$')
          ) THEN
            EXIT;
          END IF;
          end_pos := end_pos + 1;
        END LOOP;
        v_batch := nullif(trim(substring(v, pos, end_pos - pos)), '');
        pos := CASE WHEN end_pos <= pos THEN pos + 1 ELSE end_pos END;
        END IF;
      ELSIF ai = '21' THEN
        IF substring(v, pos, 2) = '10' THEN
          v_serial := NULL;
        ELSE
        end_pos := pos;
        end_pos := pos;
        WHILE end_pos <= len LOOP
          IF substring(v, end_pos, 1) = gs THEN
            EXIT;
          END IF;
          IF end_pos > pos AND (
            substring(v, end_pos, 2) = '10'
            OR (substring(v, end_pos, 2) = '01' AND substring(v, end_pos + 2, 14) ~ '^\d{14}$')
            OR (substring(v, end_pos, 2) = '17' AND substring(v, end_pos + 2, 6) ~ '^\d{6}$')
          ) THEN
            EXIT;
          END IF;
          end_pos := end_pos + 1;
        END LOOP;
        v_serial := nullif(trim(substring(v, pos, end_pos - pos)), '');
        pos := CASE WHEN end_pos <= pos THEN pos + 1 ELSE end_pos END;
        END IF;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'ok', v_gtin IS NOT NULL,
    'gtin', v_gtin,
    'expiry_yymmdd', v_expiry,
    'expiry_date',
      CASE
        WHEN v_expiry IS NOT NULL AND length(v_expiry) = 6
          THEN to_char(
            make_date(
              2000 + substring(v_expiry, 1, 2)::int,
              substring(v_expiry, 3, 2)::int,
              substring(v_expiry, 5, 2)::int
            ),
            'YYYY-MM-DD'
          )
        ELSE NULL
      END,
    'batch_lot', v_batch,
    'serial_number', v_serial,
    'raw', v
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.parse_gs1_datamatrix(text) TO authenticated;
