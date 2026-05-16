-- Pharma-Core slice: stock-take truth posting, license hard-stop, document chaining.

-- ── Regulatory: customer wholesale license ───────────────────────────────────
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS license_expiry date;

COMMENT ON COLUMN public.customers.license_expiry IS
  'Wholesale / pharmacy license expiry — blocks document→invoice conversion when past due.';

-- ── Wholesale pack size fallback (when UOM matrix row missing) ───────────────
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS units_per_pack numeric(18, 4)
    CHECK (units_per_pack IS NULL OR units_per_pack > 0);

COMMENT ON COLUMN public.products.units_per_pack IS
  'LSU count per trade pack when unit_conversion_matrix has no PACK tier.';

-- ── Stock-take: count entered in trade UOM (packs/cartons/LSU) ───────────────
ALTER TABLE public.physical_stock_take_lines
  ADD COLUMN IF NOT EXISTS count_uom_code text NOT NULL DEFAULT 'LSU',
  ADD COLUMN IF NOT EXISTS counted_qty_entered numeric(18, 4);

COMMENT ON COLUMN public.physical_stock_take_lines.count_uom_code IS
  'UOM code for counted_qty_entered (LSU, PACK, CARTON, etc.).';
COMMENT ON COLUMN public.physical_stock_take_lines.counted_qty_entered IS
  'Physical count as entered by warehouse; normalized to LSU on post.';

UPDATE public.physical_stock_take_lines
SET counted_qty_entered = counted_qty_lsu
WHERE counted_qty_entered IS NULL;

-- ── Trade qty → LSU (matrix + units_per_pack fallback) ───────────────────────
CREATE OR REPLACE FUNCTION public.resolve_trade_qty_to_lsu(
  p_sku_id uuid,
  p_qty numeric,
  p_uom_code text DEFAULT 'LSU'
)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_uom text := upper(trim(coalesce(p_uom_code, 'LSU')));
  v_factor numeric;
BEGIN
  IF p_qty IS NULL OR p_qty < 0 THEN
    RETURN 0;
  END IF;

  IF v_uom IN ('LSU', 'PIECE', 'PIECES', 'EA', 'EACH', 'UNIT', 'UNITS') THEN
    RETURN p_qty;
  END IF;

  SELECT m.lsu_per_package INTO v_factor
  FROM public.unit_conversion_matrix m
  WHERE m.sku_id = p_sku_id
    AND upper(m.uom_code) = v_uom
  LIMIT 1;

  IF (v_factor IS NULL OR v_factor <= 0) AND v_uom = 'PACK' THEN
    SELECT p.units_per_pack INTO v_factor FROM public.products p WHERE p.id = p_sku_id;
  END IF;

  IF v_factor IS NULL OR v_factor <= 0 THEN
    RAISE EXCEPTION 'No LSU conversion for SKU % and UOM %', p_sku_id, p_uom_code;
  END IF;

  RETURN p_qty * v_factor;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_trade_qty_to_lsu(uuid, numeric, text) TO authenticated;

-- ── Post stock-take: normalize packs→LSU, adjust stock_batches ───────────────
CREATE OR REPLACE FUNCTION public.post_physical_stock_take(p_stock_take_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_take public.physical_stock_takes%ROWTYPE;
  v_line record;
  v_entered numeric;
  v_counted_lsu numeric;
  v_variance numeric;
  v_remaining numeric;
  v_batch record;
  v_target_batch_id uuid;
  v_lines_posted int := 0;
  v_batches_touched int := 0;
BEGIN
  SELECT * INTO v_take FROM public.physical_stock_takes WHERE id = p_stock_take_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock take not found';
  END IF;
  IF v_take.status <> 'open' THEN
    RAISE EXCEPTION 'Stock take % is not open (status=%)', v_take.take_number, v_take.status;
  END IF;

  FOR v_line IN
    SELECT * FROM public.physical_stock_take_lines
    WHERE stock_take_id = p_stock_take_id
    ORDER BY id
  LOOP
    v_entered := coalesce(v_line.counted_qty_entered, v_line.counted_qty_lsu);
    v_counted_lsu := public.resolve_trade_qty_to_lsu(
      v_line.sku_id,
      v_entered,
      coalesce(v_line.count_uom_code, 'LSU')
    );

    UPDATE public.physical_stock_take_lines
    SET
      counted_qty_lsu = v_counted_lsu,
      counted_qty_entered = v_entered
    WHERE id = v_line.id;

    v_variance := v_counted_lsu - v_line.system_qty_lsu;
    IF abs(v_variance) < 0.0001 THEN
      v_lines_posted := v_lines_posted + 1;
      CONTINUE;
    END IF;

    IF v_line.batch_id IS NOT NULL THEN
      UPDATE public.stock_batches
      SET
        units_on_hand_lsu = GREATEST(0, units_on_hand_lsu + v_variance),
        updated_at = now()
      WHERE id = v_line.batch_id;
      v_batches_touched := v_batches_touched + 1;
    ELSE
      v_remaining := v_variance;
      IF v_remaining < 0 THEN
        FOR v_batch IN
          SELECT id, units_on_hand_lsu
          FROM public.stock_batches
          WHERE sku_id = v_line.sku_id
            AND status = 'available'
            AND units_on_hand_lsu > 0
          ORDER BY expiry_date ASC NULLS LAST, received_at ASC
        LOOP
          EXIT WHEN v_remaining >= -0.0001;
          IF v_batch.units_on_hand_lsu + v_remaining >= 0 THEN
            UPDATE public.stock_batches
            SET units_on_hand_lsu = units_on_hand_lsu + v_remaining, updated_at = now()
            WHERE id = v_batch.id;
            v_remaining := 0;
          ELSE
            v_remaining := v_remaining + v_batch.units_on_hand_lsu;
            UPDATE public.stock_batches
            SET units_on_hand_lsu = 0, updated_at = now()
            WHERE id = v_batch.id;
          END IF;
          v_batches_touched := v_batches_touched + 1;
        END LOOP;
      ELSE
        SELECT b.id INTO v_target_batch_id
        FROM public.stock_batches b
        WHERE b.sku_id = v_line.sku_id
          AND b.status = 'available'
        ORDER BY b.expiry_date DESC NULLS LAST, b.received_at DESC
        LIMIT 1;

        IF v_target_batch_id IS NOT NULL THEN
          UPDATE public.stock_batches
          SET units_on_hand_lsu = units_on_hand_lsu + v_remaining, updated_at = now()
          WHERE id = v_target_batch_id;
          v_batches_touched := v_batches_touched + 1;
        END IF;
      END IF;
    END IF;

    v_lines_posted := v_lines_posted + 1;
  END LOOP;

  UPDATE public.physical_stock_takes
  SET status = 'posted', posted_at = now()
  WHERE id = p_stock_take_id;

  RETURN jsonb_build_object(
    'stock_take_id', p_stock_take_id,
    'lines_posted', v_lines_posted,
    'batches_touched', v_batches_touched
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.post_physical_stock_take(uuid) TO authenticated;

-- ── License hard-stop on document → invoice ──────────────────────────────────
CREATE OR REPLACE FUNCTION public.convert_sales_document_to_invoice(
  p_document_id uuid,
  p_invoice_number text DEFAULT NULL,
  p_payment_terms public.invoice_payment_terms DEFAULT 'credit'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc public.sales_documents%ROWTYPE;
  v_cust public.customers%ROWTYPE;
  v_inv_id uuid;
  v_inv_num text;
  v_subtotal numeric := 0;
  v_line record;
BEGIN
  SELECT * INTO v_doc FROM public.sales_documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;
  IF v_doc.document_type NOT IN ('quotation', 'proforma', 'tax_invoice') THEN
    RAISE EXCEPTION 'Only quotation, proforma, or tax_invoice can convert to invoice';
  END IF;
  IF v_doc.invoice_id IS NOT NULL THEN
    RAISE EXCEPTION 'Document already linked to invoice %', v_doc.invoice_id;
  END IF;

  SELECT * INTO v_cust FROM public.customers WHERE id = v_doc.customer_id;
  IF v_cust.license_expiry IS NOT NULL AND v_cust.license_expiry < CURRENT_DATE THEN
    RAISE EXCEPTION 'REGULATORY_HARD_STOP: Customer license expired on %. Conversion blocked.',
      v_cust.license_expiry
      USING ERRCODE = 'P0001';
  END IF;

  v_inv_num := COALESCE(NULLIF(trim(p_invoice_number), ''), v_doc.document_number);

  FOR v_line IN
    SELECT * FROM public.sales_document_lines WHERE document_id = p_document_id ORDER BY line_no
  LOOP
    v_subtotal := v_subtotal + COALESCE(v_line.unit_price, 0) * v_line.quantity_lsu
      * (1 - COALESCE(v_line.line_discount_percent, 0) / 100);
  END LOOP;

  INSERT INTO public.invoices (
    customer_id,
    invoice_number,
    invoice_date,
    total_amount,
    total_paid,
    payment_status,
    payment_terms,
    currency,
    source,
    created_by
  ) VALUES (
    v_doc.customer_id,
    v_inv_num,
    CURRENT_DATE,
    GREATEST(v_subtotal, 0),
    0,
    'due',
    p_payment_terms,
    v_doc.currency,
    'document_conversion',
    v_doc.created_by
  )
  RETURNING id INTO v_inv_id;

  FOR v_line IN
    SELECT * FROM public.sales_document_lines WHERE document_id = p_document_id ORDER BY line_no
  LOOP
    INSERT INTO public.invoice_line_items (
      invoice_id,
      sku_id,
      quantity,
      sell_uom_code,
      unit_price,
      line_discount_percent,
      line_discount_amount,
      bonus_qty_lsu,
      line_total
    ) VALUES (
      v_inv_id,
      v_line.sku_id,
      v_line.quantity_lsu,
      v_line.sell_uom_code,
      COALESCE(v_line.unit_price, 0),
      COALESCE(v_line.line_discount_percent, 0),
      0,
      COALESCE(v_line.bonus_qty_lsu, 0),
      COALESCE(v_line.unit_price, 0) * v_line.quantity_lsu
        * (1 - COALESCE(v_line.line_discount_percent, 0) / 100)
    );
  END LOOP;

  UPDATE public.sales_documents
  SET
    status = 'converted',
    invoice_id = v_inv_id,
    updated_at = now()
  WHERE id = p_document_id;

  RETURN jsonb_build_object(
    'invoice_id', v_inv_id,
    'invoice_number', v_inv_num,
    'total_amount', v_subtotal
  );
END;
$$;

-- ── Chain documents: quotation → proforma → tax_invoice → packing_list ───────
CREATE OR REPLACE FUNCTION public.chain_sales_document(
  p_parent_id uuid,
  p_child_type public.sales_document_type,
  p_child_number text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent public.sales_documents%ROWTYPE;
  v_child_id uuid;
  v_child_num text;
  v_expected public.sales_document_type;
  v_line_no int := 0;
  v_line record;
BEGIN
  SELECT * INTO v_parent FROM public.sales_documents WHERE id = p_parent_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent document not found';
  END IF;

  v_expected := CASE v_parent.document_type
    WHEN 'quotation' THEN 'proforma'
    WHEN 'proforma' THEN 'tax_invoice'
    WHEN 'tax_invoice' THEN 'packing_list'
    ELSE NULL
  END;

  IF v_expected IS NULL OR p_child_type <> v_expected THEN
    RAISE EXCEPTION 'Cannot chain % to %', v_parent.document_type, p_child_type;
  END IF;

  v_child_num := COALESCE(
    NULLIF(trim(p_child_number), ''),
    v_parent.document_number || '-' || upper(replace(p_child_type::text, '_', ''))
  );

  INSERT INTO public.sales_documents (
    document_type,
    document_number,
    status,
    customer_id,
    parent_document_id,
    currency,
    subtotal,
    discount_total,
    total_amount,
    created_by,
    assigned_rep_id
  ) VALUES (
    p_child_type,
    v_child_num,
    'draft',
    v_parent.customer_id,
    p_parent_id,
    v_parent.currency,
    v_parent.subtotal,
    v_parent.discount_total,
    v_parent.total_amount,
    v_parent.created_by,
    v_parent.assigned_rep_id
  )
  RETURNING id INTO v_child_id;

  IF p_child_type = 'packing_list' THEN
    FOR v_line IN
      SELECT l.*, p.storage_condition, p.brand_name
      FROM public.sales_document_lines l
      JOIN public.products p ON p.id = l.sku_id
      WHERE l.document_id = p_parent_id
      ORDER BY
        CASE coalesce(p.storage_condition, 'ambient')
          WHEN 'cold_chain' THEN 1
          WHEN 'controlled' THEN 2
          WHEN 'ambient' THEN 3
          ELSE 4
        END,
        p.brand_name,
        l.line_no
    LOOP
      v_line_no := v_line_no + 1;
      INSERT INTO public.sales_document_lines (
        document_id, line_no, sku_id, batch_id, quantity_lsu,
        sell_uom_code, unit_price, line_discount_percent, bonus_qty_lsu, notes
      ) VALUES (
        v_child_id, v_line_no, v_line.sku_id, v_line.batch_id, v_line.quantity_lsu,
        v_line.sell_uom_code, v_line.unit_price, v_line.line_discount_percent,
        v_line.bonus_qty_lsu, v_line.notes
      );
    END LOOP;
  ELSE
    FOR v_line IN
      SELECT * FROM public.sales_document_lines
      WHERE document_id = p_parent_id
      ORDER BY line_no
    LOOP
      v_line_no := v_line_no + 1;
      INSERT INTO public.sales_document_lines (
        document_id, line_no, sku_id, batch_id, quantity_lsu,
        sell_uom_code, unit_price, line_discount_percent, bonus_qty_lsu, notes
      ) VALUES (
        v_child_id, v_line_no, v_line.sku_id, v_line.batch_id, v_line.quantity_lsu,
        v_line.sell_uom_code, v_line.unit_price, v_line.line_discount_percent,
        v_line.bonus_qty_lsu, v_line.notes
      );
    END LOOP;
  END IF;

  UPDATE public.sales_documents
  SET status = 'converted', updated_at = now()
  WHERE id = p_parent_id;

  RETURN jsonb_build_object(
    'child_id', v_child_id,
    'child_number', v_child_num,
    'child_type', p_child_type
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.chain_sales_document(uuid, public.sales_document_type, text) TO authenticated;

-- Backfill units_per_pack from PACK tier where missing
UPDATE public.products p
SET units_per_pack = m.lsu_per_package
FROM public.unit_conversion_matrix m
WHERE m.sku_id = p.id
  AND upper(m.uom_code) = 'PACK'
  AND p.units_per_pack IS NULL;
