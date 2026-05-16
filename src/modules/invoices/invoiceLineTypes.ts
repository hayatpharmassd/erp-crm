export interface InvoiceLineDraft {
  id?: string
  sku_id: string
  quantity: number
  unit_price: number
  sell_uom_code: string
  line_discount_percent: number
  line_discount_amount: number
  bonus_qty_lsu: number
  line_kind?: 'sale' | 'bonus'
  discount_rule_id?: string | null
}

export interface DiscountRuleRow {
  id: string
  name: string
  rule_type: string
  min_qty_lsu: number | null
  discount_percent: number | null
  discount_amount: number | null
  buy_qty_lsu: number | null
  bonus_qty_lsu: number | null
}
