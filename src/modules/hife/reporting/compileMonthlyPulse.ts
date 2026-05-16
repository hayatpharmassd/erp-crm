import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../../types/database'
import { monthEndISO, priorMonthFirstISO } from './monthlyStrategicHelpers'

export type MonthlyCompiledPulse = {
  month_start: string
  month_end: string
  rollup_days: number
  pharmacy_visits_sum: number
  doctor_visits_sum: number
  orders_placed_sum: number
  stock_issue_sum: number
  expiry_risk_sum: number
}

export type TerritoryGrowthMetrics = {
  prior_month_start: string
  prior_month_end: string
  unique_facilities_current: number
  unique_facilities_prior: number
  pharmacy_visits_current: number
  pharmacy_visits_prior: number
  doctor_visits_current: number
  doctor_visits_prior: number
}

export type MonthlyExecutivePulse = MonthlyCompiledPulse & {
  territory_growth: TerritoryGrowthMetrics
  sales_attainment_pct: number | null
}

function monthRangeUtc(monthStart: string, monthEnd: string): { start: string; end: string } {
  return {
    start: `${monthStart}T00:00:00+02:00`,
    end: `${monthEnd}T23:59:59.999+02:00`,
  }
}

async function visitReachForMonth(
  supabase: SupabaseClient<Database>,
  profileId: string,
  monthStart: string,
  monthEnd: string,
): Promise<{
  pharmacy_visits: number
  doctor_visits: number
  unique_facilities: number
}> {
  const { start, end } = monthRangeUtc(monthStart, monthEnd)
  const [pharmRes, docRes] = await Promise.all([
    supabase
      .from('crm_pharmacy_smart_visits')
      .select('facility_id')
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
  if (pharmRes.error) throw pharmRes.error
  if (docRes.error) throw docRes.error
  const fac = new Set<string>()
  const pharmRows = pharmRes.data ?? []
  const docRows = docRes.data ?? []
  for (const r of pharmRows) fac.add(r.facility_id)
  for (const r of docRows) fac.add(r.facility_id)
  return {
    pharmacy_visits: pharmRows.length,
    doctor_visits: docRows.length,
    unique_facilities: fac.size,
  }
}

/** Distinct facility reach + visit velocity vs prior month (engine territory growth signal). */
export async function compileMonthlyTerritoryGrowth(
  supabase: SupabaseClient<Database>,
  profileId: string,
  reportMonthFirst: string,
): Promise<TerritoryGrowthMetrics> {
  const monthEnd = monthEndISO(reportMonthFirst)
  const priorStart = priorMonthFirstISO(reportMonthFirst)
  const priorEnd = monthEndISO(priorStart)

  const [cur, prev] = await Promise.all([
    visitReachForMonth(supabase, profileId, reportMonthFirst, monthEnd),
    visitReachForMonth(supabase, profileId, priorStart, priorEnd),
  ])

  return {
    prior_month_start: priorStart,
    prior_month_end: priorEnd,
    unique_facilities_current: cur.unique_facilities,
    unique_facilities_prior: prev.unique_facilities,
    pharmacy_visits_current: cur.pharmacy_visits,
    pharmacy_visits_prior: prev.pharmacy_visits,
    doctor_visits_current: cur.doctor_visits,
    doctor_visits_prior: prev.doctor_visits,
  }
}

export async function compileMonthlyExecutivePulse(
  supabase: SupabaseClient<Database>,
  profileId: string,
  reportMonthFirst: string,
  salesActual: number | null,
  salesTarget: number | null,
): Promise<MonthlyExecutivePulse> {
  const monthEnd = monthEndISO(reportMonthFirst)
  const [pulse, territory_growth] = await Promise.all([
    compileMonthlyPulseFromRollups(supabase, profileId, reportMonthFirst, monthEnd),
    compileMonthlyTerritoryGrowth(supabase, profileId, reportMonthFirst),
  ])
  const sales_attainment_pct =
    salesActual != null && salesTarget != null && salesTarget > 0
      ? Math.round((salesActual / salesTarget) * 1000) / 10
      : null
  return {
    ...pulse,
    territory_growth,
    sales_attainment_pct,
  }
}

/** Sum numeric keys from evening rollup rows for the month (Africa/Juba calendar dates). */
export async function compileMonthlyPulseFromRollups(
  supabase: SupabaseClient<Database>,
  profileId: string,
  monthStart: string,
  monthEnd: string,
): Promise<MonthlyCompiledPulse> {
  const { data, error } = await supabase
    .from('crm_daily_evening_rollups')
    .select('rollup_date, aggregated_snapshot')
    .eq('profile_id', profileId)
    .gte('rollup_date', monthStart)
    .lte('rollup_date', monthEnd)

  if (error) throw error

  let pharmacy_visits_sum = 0
  let doctor_visits_sum = 0
  let orders_placed_sum = 0
  let stock_issue_sum = 0
  let expiry_risk_sum = 0

  for (const row of data ?? []) {
    const j = (row.aggregated_snapshot ?? {}) as Record<string, unknown>
    pharmacy_visits_sum += Number(j.pharmacy_visits) || 0
    doctor_visits_sum += Number(j.doctor_visits) || 0
    orders_placed_sum += Number(j.orders_placed) || 0
    stock_issue_sum += Number(j.stock_issue_count) || 0
    expiry_risk_sum += Number(j.expiry_risk_count) || 0
  }

  return {
    month_start: monthStart,
    month_end: monthEnd,
    rollup_days: data?.length ?? 0,
    pharmacy_visits_sum,
    doctor_visits_sum,
    orders_placed_sum,
    stock_issue_sum,
    expiry_risk_sum,
  }
}
