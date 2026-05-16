import type { InvoiceLineDraft } from '@/modules/invoices/invoiceLineTypes'

export const MAX_POS_DISCOUNT_PERCENT = 10

export function lineDiscountExceedsGridlock(
  line: Pick<InvoiceLineDraft, 'line_discount_percent' | 'line_discount_amount' | 'quantity' | 'unit_price'>,
): boolean {
  const gross = (line.quantity || 0) * (line.unit_price || 0)
  if (gross <= 0) return false
  const pct = line.line_discount_percent || 0
  if (pct > MAX_POS_DISCOUNT_PERCENT) return true
  const amtPct = gross > 0 ? ((line.line_discount_amount || 0) / gross) * 100 : 0
  return amtPct > MAX_POS_DISCOUNT_PERCENT
}

export function linesExceedDiscountGridlock(lines: InvoiceLineDraft[]): boolean {
  return lines.some((l) => l.sku_id && lineDiscountExceedsGridlock(l))
}

export function cartDiscountExceedsGridlock(percent: number): boolean {
  return percent > MAX_POS_DISCOUNT_PERCENT
}

/** Convert display amount using locked SSP per 1 USD. */
export function convertPosAmount(
  amount: number,
  from: 'USD' | 'SSP',
  to: 'USD' | 'SSP',
  lockedRate: number,
): number {
  if (from === to || lockedRate <= 0) return amount
  if (from === 'USD' && to === 'SSP') return amount * lockedRate
  return amount / lockedRate
}
