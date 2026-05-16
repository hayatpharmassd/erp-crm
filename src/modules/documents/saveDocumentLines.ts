import { wholesaleDb } from '@/lib/wholesaleDb'
import type { DocumentLineDraft } from './documentLineTypes'

function lineSubtotal(l: DocumentLineDraft): number {
  const gross = l.quantity_lsu * l.unit_price
  return gross * (1 - (l.line_discount_percent || 0) / 100)
}

export async function fetchDocumentLines(documentId: string): Promise<DocumentLineDraft[]> {
  const { data, error } = await wholesaleDb
    .from('sales_document_lines')
    .select('id, line_no, sku_id, quantity_lsu, unit_price, sell_uom_code, line_discount_percent, bonus_qty_lsu')
    .eq('document_id', documentId)
    .order('line_no')

  if (error) throw error

  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    line_no: Number(r.line_no),
    sku_id: String(r.sku_id),
    quantity_lsu: Number(r.quantity_lsu),
    unit_price: Number(r.unit_price),
    sell_uom_code: String(r.sell_uom_code ?? 'LSU'),
    line_discount_percent: Number(r.line_discount_percent ?? 0),
    bonus_qty_lsu: Number(r.bonus_qty_lsu ?? 0),
  }))
}

export async function saveDocumentLines(documentId: string, lines: DocumentLineDraft[]) {
  const valid = lines.filter((l) => l.sku_id && l.quantity_lsu > 0)

  await wholesaleDb.from('sales_document_lines').delete().eq('document_id', documentId)

  if (!valid.length) {
    await wholesaleDb.from('sales_documents').update({ subtotal: 0, total_amount: 0, updated_at: new Date().toISOString() }).eq('id', documentId)
    return 0
  }

  const rows = valid.map((l, i) => ({
    document_id: documentId,
    line_no: l.line_no || i + 1,
    sku_id: l.sku_id,
    quantity_lsu: l.quantity_lsu,
    sell_uom_code: l.sell_uom_code || 'LSU',
    unit_price: l.unit_price,
    line_discount_percent: l.line_discount_percent,
    bonus_qty_lsu: l.bonus_qty_lsu,
  }))

  const { error } = await wholesaleDb.from('sales_document_lines').insert(rows)
  if (error) throw error

  const subtotal = valid.reduce((s, l) => s + lineSubtotal(l), 0)
  await wholesaleDb
    .from('sales_documents')
    .update({ subtotal, total_amount: subtotal, updated_at: new Date().toISOString() })
    .eq('id', documentId)

  return subtotal
}
