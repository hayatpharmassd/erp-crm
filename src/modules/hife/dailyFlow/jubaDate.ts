/** Calendar day in Africa/Juba (South Sudan) for CRM daily rhythm alignment with migrations. */

export function formatDateInTimeZone(isoLike: Date | string, timeZone: string): string {
  const d = typeof isoLike === 'string' ? new Date(isoLike) : isoLike
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export const CRM_FIELD_DAY_TZ = 'Africa/Juba'

export function jubaTodayISO(): string {
  return formatDateInTimeZone(new Date(), CRM_FIELD_DAY_TZ)
}

export function jubaYesterdayISO(): string {
  const today = jubaTodayISO()
  const [y, m, d] = today.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() - 1)
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}
