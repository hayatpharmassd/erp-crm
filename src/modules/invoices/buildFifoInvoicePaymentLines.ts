import type { InvoiceAging } from '../../types'

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

export interface FifoPaymentLine {
  invoice_id: string
  amount_applied: number
  currency: string
}

/** Oldest invoice first; USD pool and SSP pool are applied separately. */
export function buildFifoInvoicePaymentLines(
  openInvoices: InvoiceAging[],
  amountUsd: number,
  amountSsp: number,
): {
  lines: FifoPaymentLine[]
  unappliedUsd: number
  unappliedSsp: number
} {
  const sorted = [...openInvoices].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date))
  const lines: FifoPaymentLine[] = []
  let remUsd = round2(amountUsd)
  let remSsp = round2(amountSsp)

  for (const inv of sorted) {
    if (inv.payment_status === 'paid' || inv.payment_status === 'written_off') continue
    const due = Math.max(0, Number(inv.balance_due ?? 0))
    if (due <= 0) continue

    const cur = (inv.currency || 'USD').toUpperCase()
    if (cur === 'USD' && remUsd > 0) {
      const app = round2(Math.min(due, remUsd))
      if (app > 0) {
        lines.push({ invoice_id: inv.id, amount_applied: app, currency: 'USD' })
        remUsd = round2(remUsd - app)
      }
    } else if (cur === 'SSP' && remSsp > 0) {
      const app = round2(Math.min(due, remSsp))
      if (app > 0) {
        lines.push({ invoice_id: inv.id, amount_applied: app, currency: 'SSP' })
        remSsp = round2(remSsp - app)
      }
    }
  }

  return { lines, unappliedUsd: remUsd, unappliedSsp: remSsp }
}
