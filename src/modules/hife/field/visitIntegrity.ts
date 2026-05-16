/** Defaults tuned for SS context — tune via env later if needed. */
export const GPS_VARIANCE_ALERT_METERS = 500
export const MIN_DOCTOR_VISIT_DURATION_SEC = 120
export const MIN_PHARMACY_VISIT_DURATION_SEC = 120

export function haversineMeters(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000
  const φ1 = (aLat * Math.PI) / 180
  const φ2 = (bLat * Math.PI) / 180
  const Δφ = ((bLat - aLat) * Math.PI) / 180
  const Δλ = ((bLon - aLon) * Math.PI) / 180
  const s =
    Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2)
  const c = 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s))
  return R * c
}

export function visitDurationSeconds(visitStartedAt: string | null, submittedAt: string): number | null {
  if (!visitStartedAt) return null
  const a = new Date(visitStartedAt).getTime()
  const b = new Date(submittedAt).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.max(0, Math.round((b - a) / 1000))
}

export function gpsVarianceFlag(params: {
  facilityLat: number | null
  facilityLon: number | null
  submitLat: number | null
  submitLon: number | null
  thresholdMeters?: number
}): { flagged: boolean; meters: number | null } {
  const thr = params.thresholdMeters ?? GPS_VARIANCE_ALERT_METERS
  const { facilityLat: lat1, facilityLon: lon1, submitLat: lat2, submitLon: lon2 } = params
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) {
    return { flagged: false, meters: null }
  }
  const meters = haversineMeters(lat1, lon1, lat2, lon2)
  return { flagged: meters > thr, meters }
}
