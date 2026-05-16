import { CRM_FIELD_DAY_TZ, formatDateInTimeZone } from '../dailyFlow/jubaDate'

/** Calendar arithmetic on plain `YYYY-MM-DD` strings (aligned with `jubaYesterdayISO`). */
export function addCalendarDaysISO(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + delta)
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/** Short weekday Mon–Sun for `ref` interpreted in Africa/Juba. */
function jubaWeekdayShort(ref: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: CRM_FIELD_DAY_TZ,
  }).format(ref)
}

/** Monday ISO date (`YYYY-MM-DD`) for the Juba-local week containing `ref`. */
export function jubaWeekMondayISO(ref: Date = new Date()): string {
  const today = formatDateInTimeZone(ref, CRM_FIELD_DAY_TZ)
  const map: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  }
  const wd = jubaWeekdayShort(ref)
  const offset = map[wd] ?? 0
  return addCalendarDaysISO(today, -offset)
}

export function jubaWeekSundayISO(mondayISO: string): string {
  return addCalendarDaysISO(mondayISO, 6)
}

/** Inclusive `submitted_at` bounds for smart visits in a Juba calendar week (Mon–Sun). South Sudan is UTC+2 year-round. */
export function jubaWeekSubmittedAtRangeUtcStrings(mondayISO: string, sundayISO: string): { start: string; end: string } {
  return {
    start: `${mondayISO}T00:00:00+02:00`,
    end: `${sundayISO}T23:59:59.999+02:00`,
  }
}
