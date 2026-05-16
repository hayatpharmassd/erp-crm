import type { Json } from '../../../types/database'

export type PriorityVisitRef = {
  kind: 'facility' | 'pharmacy' | 'clinic'
  id: string
  label: string
  subtitle?: string
}

export type PharmacySummarySnap = {
  stock_issues?: unknown
  expiry_risks?: unknown
  competitor_activity?: {
    competitor_products_available?: boolean | null
    competitor_products?: string[]
    promotions?: boolean | null
    notes?: string | null
  }
  order_taken?: boolean | null
}

export type EveningRollupAggregation = {
  rollup_day: string
  pharmacy_visits: number
  doctor_visits: number
  calls_made: number
  orders_placed: number
  stock_issue_count: number
  expiry_risk_count: number
  stock_issues: string[]
  expiry_risk_labels: string[]
  competitor_notes: string[]
  followups_scheduled: number
  coverage_pct_estimate: number | null
}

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

export function aggregateEveningRollup(params: {
  jubaDay: string
  pharmacyRows: { id: string; summary_snapshot: Json | null }[]
  doctorRows: { id: string }[]
  goalCalls: number
}): EveningRollupAggregation {
  const stockSet = new Set<string>()
  const expiryLines: string[] = []
  const competitorNotes: string[] = []

  for (const row of params.pharmacyRows) {
    const snap = (row.summary_snapshot ?? {}) as PharmacySummarySnap
    for (const s of asStringArray(snap.stock_issues)) stockSet.add(s)
    expiryLines.push(...expiryRiskLines(snap.expiry_risks))
    const ca = snap.competitor_activity
    if (ca?.notes?.trim()) competitorNotes.push(ca.notes.trim())
    if (ca?.competitor_products?.length) {
      competitorNotes.push(`Competitors: ${ca.competitor_products.join(', ')}`)
    }
  }

  let orders = 0
  for (const row of params.pharmacyRows) {
    const snap = (row.summary_snapshot ?? {}) as PharmacySummarySnap
    if (snap.order_taken === true) orders += 1
  }

  const pharm = params.pharmacyRows.length
  const doc = params.doctorRows.length
  const calls = pharm + doc
  const goal = Math.max(1, params.goalCalls || 10)
  const coverage = Math.min(100, Math.round((calls / goal) * 100))

  return {
    rollup_day: params.jubaDay,
    pharmacy_visits: pharm,
    doctor_visits: doc,
    calls_made: calls,
    orders_placed: orders,
    stock_issue_count: stockSet.size,
    expiry_risk_count: expiryLines.length,
    stock_issues: [...stockSet],
    expiry_risk_labels: expiryLines,
    competitor_notes: competitorNotes,
    followups_scheduled: doc,
    coverage_pct_estimate: coverage,
  }
}
