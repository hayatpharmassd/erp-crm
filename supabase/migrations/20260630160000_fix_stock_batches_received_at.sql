-- Repair: stock_batches from pharma ledger may lack received_at / wholesale columns.
-- Idempotent — safe if 20260630120000 already upgraded the table.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'stock_batches'
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'batch_id'
  ) THEN
    ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS id uuid;
    UPDATE public.stock_batches SET id = batch_id WHERE id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS stock_batches_id_uidx ON public.stock_batches (id);
  END IF;

  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS batch_number text;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS received_at date;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS units_on_hand_lsu numeric(18, 4);
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS bin_id uuid;
  ALTER TABLE public.stock_batches ADD COLUMN IF NOT EXISTS status text;

  UPDATE public.stock_batches sb
  SET received_at = COALESCE(sb.received_at, sb.created_at::date, CURRENT_DATE)
  WHERE sb.received_at IS NULL;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'batch_id'
  ) THEN
    EXECUTE $q$
      UPDATE public.stock_batches sb
      SET batch_number = COALESCE(
        sb.batch_number,
        'B-' || substr(COALESCE(sb.id, sb.batch_id)::text, 1, 8)
      )
      WHERE sb.batch_number IS NULL
    $q$;
  ELSE
    UPDATE public.stock_batches sb
    SET batch_number = COALESCE(sb.batch_number, 'B-' || substr(sb.id::text, 1, 8))
    WHERE sb.batch_number IS NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'quarantine_status'
  ) THEN
    EXECUTE $q$
      UPDATE public.stock_batches sb
      SET status = COALESCE(
        sb.status,
        CASE
          WHEN sb.quarantine_status IN ('active', 'released') THEN 'available'
          WHEN sb.quarantine_status = 'quarantine' THEN 'quarantine'
          WHEN sb.quarantine_status = 'blocked' THEN 'recalled'
          ELSE 'available'
        END
      )
      WHERE sb.status IS NULL
    $q$;
  ELSE
    UPDATE public.stock_batches SET status = COALESCE(status, 'available') WHERE status IS NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stock_batches' AND column_name = 'units_remaining'
  ) THEN
    EXECUTE $q$
      UPDATE public.stock_batches sb
      SET units_on_hand_lsu = COALESCE(
        NULLIF(sb.units_on_hand_lsu, 0),
        sb.units_remaining,
        sb.total_units,
        0
      )
      WHERE sb.units_on_hand_lsu IS NULL
         OR (sb.units_on_hand_lsu = 0 AND COALESCE(sb.units_remaining, sb.total_units, 0) > 0)
    $q$;
  ELSE
    UPDATE public.stock_batches SET units_on_hand_lsu = COALESCE(units_on_hand_lsu, 0)
    WHERE units_on_hand_lsu IS NULL;
  END IF;
END $$;

-- Drop broken index if a prior push failed mid-create, then recreate on received_at.
DROP INDEX IF EXISTS public.stock_batches_fefo_idx;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'stock_batches'
      AND column_name = 'received_at'
  ) THEN
    EXECUTE $idx$
      CREATE INDEX IF NOT EXISTS stock_batches_fefo_idx
        ON public.stock_batches (sku_id, expiry_date NULLS LAST, received_at)
    $idx$;
  END IF;
END $$;
