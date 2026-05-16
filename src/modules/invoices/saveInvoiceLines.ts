import { wholesaleDb } from '@/lib/wholesaleDb'
import { calcLineTotal } from './invoiceLineMath'
import type { InvoiceLineDraft } from './invoiceLineTypes'

export async function saveInvoiceLines(invoiceId: string, lines: InvoiceLineDraft[]) {
  const valid = lines.filter((l) => l.sku_id && l.quantity > 0)

  await wholesaleDb.from('invoice_line_items').delete().eq('invoice_id', invoiceId)

  if (!valid.length) return 0

  const rows = valid.map((l) => ({
    invoice_id: invoiceId,
    sku_id: l.sku_id,
    quantity: l.quantity,
    sell_uom_code: l.sell_uom_code || 'LSU',
    unit_price: l.line_kind === 'bonus' ? 0 : l.unit_price,
    line_discount_percent: l.line_discount_percent,
    line_discount_amount: l.line_discount_amount,
    bonus_qty_lsu: l.line_kind === 'bonus' ? 0 : l.bonus_qty_lsu,
    discount_rule_id: l.discount_rule_id ?? null,
    line_kind: l.line_kind ?? (l.unit_price === 0 && l.quantity > 0 ? 'bonus' : 'sale'),
    line_total: l.line_kind === 'bonus' ? 0 : calcLineTotal(l),
  }))

  const { error } = await wholesaleDb.from('invoice_line_items').insert(rows)
  if (error) throw error

  const { error: allocErr } = await wholesaleDb.rpc('allocate_whole_invoice_inventory_fefo', {
    p_invoice_id: invoiceId,
  })
  if (allocErr) throw allocErr

  return valid
    .filter((l) => l.line_kind !== 'bonus')
    .reduce((s, l) => s + calcLineTotal(l), 0)
}

export async function fetchInvoiceLines(invoiceId: string): Promise<InvoiceLineDraft[]> {
  const { data, error } = await wholesaleDb
    .from('invoice_line_items')
    .select(
      'id, sku_id, quantity, unit_price, sell_uom_code, line_discount_percent, line_discount_amount, bonus_qty_lsu, discount_rule_id, line_kind',
    )
    .eq('invoice_id', invoiceId)
    .order('created_at')

  if (error) throw error

  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    sku_id: String(r.sku_id),
    quantity: Number(r.quantity),
    unit_price: Number(r.unit_price),
    sell_uom_code: String(r.sell_uom_code ?? 'LSU'),
    line_discount_percent: Number(r.line_discount_percent ?? 0),
    line_discount_amount: Number(r.line_discount_amount ?? 0),
    bonus_qty_lsu: Number(r.bonus_qty_lsu ?? 0),
    line_kind: (r.line_kind as 'sale' | 'bonus' | undefined) ?? 'sale',
    discount_rule_id: (r.discount_rule_id as string | null) ?? null,
  }))
}
