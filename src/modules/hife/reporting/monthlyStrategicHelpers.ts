import type { Json } from '@/types/database'
import { CRM_FIELD_DAY_TZ, formatDateInTimeZone } from '@/modules/hife/dailyFlow/jubaDate'

export type KeyAccountRow = {
  account_name: string
  vs_target_pct: number | null
  performance_note: string
}

function monthFirstFromParts(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}-01`
}

export function monthEndISO(monthFirst: string): string {
  const [yStr, mStr] = monthFirst.split('-').map(Number)
  const last = new Date(Date.UTC(yStr, mStr, 0))
  return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, '0')}-${String(last.getUTCDate()).padStart(2, '0')}`
}

/** Previous calendar month first day (`YYYY-MM-01`), UTC-safe for SS reporting months. */
export function priorMonthFirstISO(monthFirst: string): string {
  const [y, m] = monthFirst.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 2, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
}

export function jubaMonthFirstISO(ref: Date = new Date()): string {
  const today = formatDateInTimeZone(ref, CRM_FIELD_DAY_TZ)
  const [y, m] = today.split('-').map(Number)
  return monthFirstFromParts(y, m)
}

export function parseKeyAccounts(raw: Json | null): KeyAccountRow[] {
  if (!Array.isArray(raw)) return [{ account_name: '', vs_target_pct: null, performance_note: '' }]
  const rows = raw.filter(Boolean) as Record<string, unknown>[]
  if (rows.length === 0) return [{ account_name: '', vs_target_pct: null, performance_note: '' }]
  return rows.map((r) => ({
    account_name: typeof r.account_name === 'string' ? r.account_name : '',
    vs_target_pct:
      typeof r.vs_target_pct === 'number' && Number.isFinite(r.vs_target_pct) ? r.vs_target_pct : null,
    performance_note: typeof r.performance_note === 'string' ? r.performance_note : '',
  }))
}
