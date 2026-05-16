import type { InvoiceLineDraft } from './invoiceLineTypes'

/** $0 FEFO bonus row — deducts stock but not revenue. */
export function buildBonusLine(parent: InvoiceLineDraft, bonusQtyLsu: number): InvoiceLineDraft {
  return {
    sku_id: parent.sku_id,
    quantity: bonusQtyLsu,
    unit_price: 0,
    sell_uom_code: parent.sell_uom_code || 'PACK',
    line_discount_percent: 0,
    line_discount_amount: 0,
    bonus_qty_lsu: 0,
    line_kind: 'bonus',
    discount_rule_id: parent.discount_rule_id ?? null,
  }
}

export function isBonusLine(line: InvoiceLineDraft): boolean {
  return line.line_kind === 'bonus' || (line.unit_price === 0 && line.quantity > 0 && line.line_kind !== 'sale')
}
