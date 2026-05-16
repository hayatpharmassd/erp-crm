import type { Json } from '@/types/database'
import type { WeeklyCompiledSnapshot } from './compileWeeklyMetrics'
import { computeRepMindsetScore } from './mindsetScore'

export type ExecutiveRepRow = {
  profile_id: string
  full_name: string
  status: string
  mindset_score: number
  coverage_pct: number | null
  tier_a_pct: number | null
  tier_b_pct: number | null
  tier_c_pct: number | null
  sow_orders: number
  sow_competitor_signals: number
  sow_order_conversion_pct: number | null
  sow_competitor_pressure_pct: number | null
  sow_wallet_vs_comp_pct: number | null
  stock_issues: number
  expiry_alerts: number
  wins_preview: string
  challenges_preview: string
}

export type ExecutiveOrgRollup = {
  avg_mindset: number | null
  weighted_coverage_pct: number | null
  tier_agg: { segment: 'A' | 'B' | 'C'; visited: number; assigned: number }[]
  total_orders: number
  total_comp_signals: number
  total_pharm_visits: number
  total_stock_issues: number
  total_expiry: number
  org_order_conversion_pct: number | null
  org_comp_pressure_pct: number | null
  org_wallet_vs_comp_pct: number | null
}

export type ExecutiveWeeklyPayload = {
  period_end: string
  period_start: string
  generated_at_iso: string
  submitted_count: number
  reps: ExecutiveRepRow[]
  rollup: ExecutiveOrgRollup
  /** Deduped narrative lines from compiled snapshots (capped). */
  critical_alerts: { stock_issues: string[]; expiry_risks: string[] }
  /** Sales manager coaching notes for Senior PM (from crm_weekly_manager_summaries). */
  manager_summaries: {
    manager_name: string
    coaching_notes: string
    market_intelligence_notes: string
  }[]
}

function pctVisitedAssigned(visited: number, assigned: number): number | null {
  if (assigned <= 0) return null
  return Math.min(100, Math.round((visited / assigned) * 100))
}

function parseSnapshot(compiled_snapshot: Json | null): Partial<WeeklyCompiledSnapshot> | null {
  if (!compiled_snapshot || typeof compiled_snapshot !== 'object') return null
  return compiled_snapshot as Partial<WeeklyCompiledSnapshot>
}

function pushUniqueLines(bucket: string[], next: string[] | undefined, cap: number) {
  if (!next?.length) return
  for (const raw of next) {
    const line = raw.trim()
    if (!line || bucket.includes(line)) continue
    bucket.push(line)
    if (bucket.length >= cap) break
  }
}

export function buildExecutiveWeeklyPayload(params: {
  period_end: string
  rows: Array<{
    profile_id: string
    status: string
    wins: string
    challenges: string
    compiled_snapshot: Json | null
    profiles: { full_name: string | null } | null
  }>
}): ExecutiveWeeklyPayload {
  const submitted = params.rows.filter((r) => r.status === 'submitted')
  const period_start = submitted.length
    ? parseSnapshot(submitted[0].compiled_snapshot)?.period_start ?? params.period_end
    : params.period_end

  const reps: ExecutiveRepRow[] = submitted.map((r) => {
    const snap = parseSnapshot(r.compiled_snapshot)
    const bands = snap?.territory_band ?? []
    const a = bands.find((row) => row.segment === 'A')
    const bBand = bands.find((row) => row.segment === 'B')
    const c = bands.find((row) => row.segment === 'C')
    const sow = snap?.share_of_wallet
    const wins = r.wins ?? ''
    const challenges = r.challenges ?? ''

    return {
      profile_id: r.profile_id,
      full_name: r.profiles?.full_name?.trim() || 'Rep',
      status: r.status,
      mindset_score: computeRepMindsetScore(wins, challenges),
      coverage_pct: snap?.coverage_pct ?? null,
      tier_a_pct: a ? pctVisitedAssigned(a.visited, a.assigned) : null,
      tier_b_pct: bBand ? pctVisitedAssigned(bBand.visited, bBand.assigned) : null,
      tier_c_pct: c ? pctVisitedAssigned(c.visited, c.assigned) : null,
      sow_orders: sow?.orders_captured ?? 0,
      sow_competitor_signals: sow?.competitor_presence_visits ?? 0,
      sow_order_conversion_pct: sow?.order_conversion_pct ?? null,
      sow_competitor_pressure_pct: sow?.competitor_pressure_pct ?? null,
      sow_wallet_vs_comp_pct: sow?.wallet_share_vs_competition_pct ?? null,
      stock_issues: snap?.stock_issue_count ?? 0,
      expiry_alerts: snap?.expiry_alert_count ?? 0,
      wins_preview: wins.slice(0, 280),
      challenges_preview: challenges.slice(0, 280),
    }
  })

  let covNum = 0
  let covDen = 0
  let mindsetSum = 0
  const tierAgg = [
    { segment: 'A' as const, visited: 0, assigned: 0 },
    { segment: 'B' as const, visited: 0, assigned: 0 },
    { segment: 'C' as const, visited: 0, assigned: 0 },
  ]
  let total_orders = 0
  let total_comp = 0
  let total_pharm = 0
  let total_stock = 0
  let total_exp = 0

  const stock_issue_lines: string[] = []
  const expiry_risk_lines: string[] = []

  for (const s of submitted) {
    const snap = parseSnapshot(s.compiled_snapshot)
    pushUniqueLines(stock_issue_lines, snap?.stock_issues, 60)
    pushUniqueLines(expiry_risk_lines, snap?.expiry_risk_labels, 60)
    const cov = snap?.coverage_pct
    const weight = Math.max(1, snap?.assigned_facility_count ?? 1)
    if (cov != null) {
      covNum += cov * weight
      covDen += weight
    }
    const bands = snap?.territory_band ?? []
    for (const seg of tierAgg) {
      const hit = bands.find((x) => x.segment === seg.segment)
      if (hit) {
        seg.visited += hit.visited
        seg.assigned += hit.assigned
      }
    }
    const sow = snap?.share_of_wallet
    total_orders += sow?.orders_captured ?? 0
    total_comp += sow?.competitor_presence_visits ?? 0
    total_pharm += snap?.pharmacy_visits ?? 0
    total_stock += snap?.stock_issue_count ?? 0
    total_exp += snap?.expiry_alert_count ?? 0
  }

  for (const row of reps) {
    mindsetSum += row.mindset_score
  }

  const org_order_conversion_pct =
    total_pharm === 0 ? null : Math.min(100, Math.round((total_orders / total_pharm) * 100))
  const org_comp_pressure_pct =
    total_pharm === 0 ? null : Math.min(100, Math.round((total_comp / total_pharm) * 100))
  const org_wallet_vs_comp_pct =
    total_comp === 0 ? null : Math.min(100, Math.round((total_orders / total_comp) * 100))

  const rollup: ExecutiveOrgRollup = {
    avg_mindset: reps.length === 0 ? null : Math.round(mindsetSum / reps.length),
    weighted_coverage_pct: covDen === 0 ? null : Math.round(covNum / covDen),
    tier_agg: tierAgg,
    total_orders,
    total_comp_signals: total_comp,
    total_pharm_visits: total_pharm,
    total_stock_issues: total_stock,
    total_expiry: total_exp,
    org_order_conversion_pct,
    org_comp_pressure_pct,
    org_wallet_vs_comp_pct,
  }

  return {
    period_end: params.period_end,
    period_start,
    generated_at_iso: new Date().toISOString(),
    submitted_count: submitted.length,
    reps,
    rollup,
    critical_alerts: { stock_issues: stock_issue_lines, expiry_risks: expiry_risk_lines },
    manager_summaries: [],
  }
}
