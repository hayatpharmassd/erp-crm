import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../../types/database'
import { accumulatePharmacyVisitSnapshots } from './snapshotMetrics'
import { accumulateShareOfWallet, type ShareOfWalletMetrics } from './shareOfWalletMetrics'
import { addCalendarDaysISO } from './jubaWeek'

export type WeeklyCompiledSnapshot = {
  /** Inclusive start of rolling window (Africa/Juba calendar date). */
  period_start: string
  /** Inclusive end of rolling window — anchors persisted `weekly_reports.period_end_date`. */
  period_end: string
  pharmacy_visits: number
  doctor_visits: number
  assigned_facility_count: number
  facilities_visited_unique: number
  coverage_pct: number | null
  stock_issue_count: number
  expiry_alert_count: number
  stock_issues: string[]
  expiry_risk_labels: string[]
  territory_band: { segment: string; visited: number; assigned: number }[]
  share_of_wallet: ShareOfWalletMetrics
}

function jubaRangeUtcIso(weekStart: string, weekEnd: string): { start: string; end: string } {
  return {
    start: `${weekStart}T00:00:00+02:00`,
    end: `${weekEnd}T23:59:59.999+02:00`,
  }
}

/** Last **7 calendar days** inclusive ending `periodEnd` (same TZ framing as legacy weekly rollup). */
export async function compileRollingSevenDayMetrics(
  supabase: SupabaseClient<Database>,
  profileId: string,
  periodEnd: string,
): Promise<WeeklyCompiledSnapshot> {
  const periodStart = addCalendarDaysISO(periodEnd, -6)
  const { start, end } = jubaRangeUtcIso(periodStart, periodEnd)

  const [accessRes, pharmRes, docRes] = await Promise.all([
    supabase.from('crm_rep_facility_access').select('facility_id').eq('profile_id', profileId),
    supabase
      .from('crm_pharmacy_smart_visits')
      .select('facility_id, summary_snapshot')
      .eq('profile_id', profileId)
      .gte('submitted_at', start)
      .lte('submitted_at', end),
    supabase
      .from('crm_doctor_smart_visits')
      .select('facility_id')
      .eq('profile_id', profileId)
      .gte('submitted_at', start)
      .lte('submitted_at', end),
  ])

  if (accessRes.error) throw accessRes.error
  if (pharmRes.error) throw pharmRes.error
  if (docRes.error) throw docRes.error

  const assignedIds = [...new Set((accessRes.data ?? []).map((r) => r.facility_id))]
  let assignedFacilities: { id: string; territory_segment: Database['public']['Enums']['crm_territory_segment'] }[] =
    []

  if (assignedIds.length > 0) {
    const facRes = await supabase
      .from('crm_health_facilities')
      .select('id, territory_segment')
      .in('id', assignedIds)
    if (facRes.error) throw facRes.error
    assignedFacilities = facRes.data ?? []
  }

  const pharmRows = pharmRes.data ?? []
  const docRows = docRes.data ?? []
  const visited = new Set<string>()
  for (const r of pharmRows) visited.add(r.facility_id)
  for (const r of docRows) visited.add(r.facility_id)

  const accum = accumulatePharmacyVisitSnapshots(pharmRows)
  const sow = accumulateShareOfWallet(pharmRows)

  const segments: Database['public']['Enums']['crm_territory_segment'][] = ['A', 'B', 'C']
  const territory_band = segments.map((segment) => {
    const assigned = assignedFacilities.filter((f) => f.territory_segment === segment).length
    const visitedCount = assignedFacilities.filter(
      (f) => f.territory_segment === segment && visited.has(f.id),
    ).length
    return { segment, visited: visitedCount, assigned }
  })

  const assignedCount = assignedFacilities.length
  const visitedUnique = [...visited].filter((id) => assignedIds.includes(id)).length
  const coverage_pct =
    assignedCount === 0 ? null : Math.min(100, Math.round((visitedUnique / assignedCount) * 100))

  return {
    period_start: periodStart,
    period_end: periodEnd,
    pharmacy_visits: pharmRows.length,
    doctor_visits: docRows.length,
    assigned_facility_count: assignedCount,
    facilities_visited_unique: visitedUnique,
    coverage_pct,
    stock_issue_count: accum.stock_issue_count,
    expiry_alert_count: accum.expiry_alert_count,
    stock_issues: accum.stock_issues,
    expiry_risk_labels: accum.expiry_risk_labels,
    territory_band,
    share_of_wallet: sow,
  }
}

/** @deprecated Prefer `compileRollingSevenDayMetrics` — kept for callers passing legacy Monday anchors. */
export async function compileWeeklyFieldMetrics(
  supabase: SupabaseClient<Database>,
  profileId: string,
  weekStartMonday: string,
): Promise<WeeklyCompiledSnapshot> {
  const periodEnd = addCalendarDaysISO(weekStartMonday, 6)
  return compileRollingSevenDayMetrics(supabase, profileId, periodEnd)
}
