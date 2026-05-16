-- Canonical inventory_items for import forms (generic + strength without typos).

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_id uuid NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  generic_name text NOT NULL,
  strength text NOT NULL,
  brand_name text,
  dosage_form text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sku_id)
);

CREATE INDEX IF NOT EXISTS inventory_items_sku_idx ON public.inventory_items (sku_id);

ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "inventory_items_regulatory_staff" ON public.inventory_items
  FOR ALL TO authenticated
  USING (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ))
  WITH CHECK (public.get_app_role() IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'store_manager', 'operations_manager'
  ));

-- Seed / refresh from products (strength_label + generic_name)
INSERT INTO public.inventory_items (sku_id, generic_name, strength, brand_name, dosage_form)
SELECT
  p.id,
  coalesce(nullif(trim(p.generic_name), ''), p.brand_name),
  coalesce(
    nullif(trim(p.strength_label), ''),
    nullif(trim(p.active_ingredients), ''),
    nullif(trim(p.dosage_form), ''),
    'As labelled'
  ),
  p.brand_name,
  p.dosage_form
FROM public.products p
WHERE p.deleted_at IS NULL
ON CONFLICT (sku_id) DO UPDATE SET
  generic_name = excluded.generic_name,
  strength = excluded.strength,
  brand_name = excluded.brand_name,
  dosage_form = excluded.dosage_form,
  updated_at = now();

-- Import form lines: inventory_items canonical names + shipment batches
CREATE OR REPLACE FUNCTION public.get_import_form_lines_for_shipment(p_shipment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ship public.landed_cost_shipments%ROWTYPE;
  v_lines jsonb;
BEGIN
  IF public.get_app_role() NOT IN (
    'admin', 'ceo', 'wholesale_manager', 'accountant', 'auditor', 'store_manager', 'operations_manager'
  ) THEN
    RAISE EXCEPTION 'Permission denied';
  END IF;

  SELECT * INTO v_ship FROM public.landed_cost_shipments WHERE id = p_shipment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shipment not found'; END IF;

  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.line_no), '[]'::jsonb)
  INTO v_lines
  FROM (
    SELECT
      row_number() OVER (ORDER BY ii.generic_name, sb.batch_number)::int AS line_no,
      ii.generic_name,
      ii.strength,
      coalesce(ii.brand_name, p.brand_name) AS brand_name,
      coalesce(sb.batch_number, '—') AS batch_no,
      sb.expiry_date,
      coalesce(nullif(trim(p.country_of_origin), ''), nullif(trim(pn.manufacturer_country), ''), '—') AS country_of_origin,
      round(coalesce(sb.units_on_hand_lsu, sb.units_remaining, sb.total_units, 0)::numeric, 2) AS quantity,
      coalesce(pn.manufacturer_name, lcs.supplier_name, '—') AS manufacturer
    FROM public.landed_cost_shipment_batches lb
    JOIN public.stock_batches sb ON sb.batch_id = lb.batch_id OR sb.id = lb.batch_id
    JOIN public.products p ON p.id = sb.sku_id
    JOIN public.inventory_items ii ON ii.sku_id = p.id
    LEFT JOIN public.regulatory_dossiers rd ON rd.product_id = p.id
    LEFT JOIN public.regulatory_product_notifications pn ON pn.dossier_id = rd.id
    JOIN public.landed_cost_shipments lcs ON lcs.id = lb.shipment_id
    WHERE lb.shipment_id = p_shipment_id
  ) x;

  RETURN jsonb_build_object(
    'shipment_id', v_ship.id,
    'shipment_reference', coalesce(v_ship.shipment_reference, 'LCS-' || substr(v_ship.id::text, 1, 8)),
    'supplier_name', v_ship.supplier_name,
    'arrival_port', v_ship.arrival_port,
    'applicant_name', 'Hayat Pharma Co. Ltd.',
    'applicant_address', 'Juba, Republic of South Sudan',
    'lines', v_lines
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_import_form_lines_for_shipment(uuid) TO authenticated;
