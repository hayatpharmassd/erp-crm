import type { InvoiceLineDraft } from './invoiceLineTypes'

export function calcLineTotal(line: Pick<
  InvoiceLineDraft,
  'quantity' | 'unit_price' | 'line_discount_percent' | 'line_discount_amount'
>): number {
  const gross = line.quantity * line.unit_price
  const afterPct = gross * (1 - (line.line_discount_percent || 0) / 100)
  return Math.max(0, afterPct - (line.line_discount_amount || 0))
}

export function sumLineTotals(lines: InvoiceLineDraft[]): number {
  return lines.reduce((s, l) => s + calcLineTotal(l), 0)
}
