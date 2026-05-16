import type { Json } from '../../../types/database'
import type { PharmacySummarySnap } from '../dailyFlow/buildEveningRollup'

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string')
}

function expiryRiskLines(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const row of v) {
    if (row && typeof row === 'object' && 'product' in row && 'risk' in row) {
      const r = row as { product?: string; risk?: string }
      out.push(`${r.product ?? 'SKU'} (${r.risk ?? 'risk'})`)
    }
  }
  return out
}

/** Merge pharmacy smart-visit snapshots for dashboards / weekly roll-ups. */
export function accumulatePharmacyVisitSnapshots(rows: { summary_snapshot: Json | null }[]): {
  stock_issue_count: number
  expiry_alert_count: number
  stock_issues: string[]
  expiry_risk_labels: string[]
} {
  const stockSet = new Set<string>()
  const expiryLines: string[] = []

  for (const row of rows) {
    const snap = (row.summary_snapshot ?? {}) as PharmacySummarySnap
    for (const s of asStringArray(snap.stock_issues)) stockSet.add(s)
    expiryLines.push(...expiryRiskLines(snap.expiry_risks))
  }

  return {
    stock_issue_count: stockSet.size,
    expiry_alert_count: expiryLines.length,
    stock_issues: [...stockSet],
    expiry_risk_labels: expiryLines,
  }
}
