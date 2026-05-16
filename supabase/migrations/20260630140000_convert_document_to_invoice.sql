-- Convert quotation / proforma sales_document → invoices + invoice_line_items.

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

GRANT EXECUTE ON FUNCTION public.convert_sales_document_to_invoice(uuid, text, public.invoice_payment_terms) TO authenticated;
