import { getCachedGeoLocation, getCachedSourceIp } from './geoLocation'
import type { AuditContextSnapshot, AuditGeoLocation } from './types'

const SESSION_KEY = 'audit_session_id'
const CORRELATION_KEY = 'audit_correlation_id'
const FINGERPRINT_KEY = 'audit_device_fingerprint'

import { clientRandomUUID } from '../utils'

function randomId(): string {
  return clientRandomUUID()
}

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    /* private mode / SSR */
  }
}

/** Stable per-tab session id for audit correlation. */
export function getAuditSessionId(): string {
  let id = read(SESSION_KEY)
  if (!id) {
    id = randomId()
    write(SESSION_KEY, id)
  }
  return id
}

/** New correlation id per user action / API call; call at start of wrapped operations. */
export function beginAuditCorrelation(): string {
  const id = randomId()
  write(CORRELATION_KEY, id)
  return id
}

export function getAuditCorrelationId(): string {
  return read(CORRELATION_KEY) ?? beginAuditCorrelation()
}

/** Best-effort device fingerprint (not for auth — audit attribution only). */
export function getDeviceFingerprint(): string {
  let fp = read(FINGERPRINT_KEY)
  if (fp) return fp

  const parts = [
    navigator.userAgent,
    navigator.language,
    String(screen.width),
    String(screen.height),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  ]
  fp = parts.join('|').slice(0, 512)
  write(FINGERPRINT_KEY, fp)
  return fp
}

export function getClientUserAgent(): string {
  return typeof navigator !== 'undefined' ? navigator.userAgent : ''
}

/** Cached geo from last refreshClientGeoLocation() (e.g. after login). */
export function getGeoLocation(): AuditGeoLocation | null {
  return getCachedGeoLocation()
}

export function buildAuditContext(overrides?: Partial<AuditContextSnapshot>): AuditContextSnapshot {
  return {
    sessionId: overrides?.sessionId ?? getAuditSessionId(),
    correlationId: overrides?.correlationId ?? getAuditCorrelationId(),
    deviceFingerprint: overrides?.deviceFingerprint ?? getDeviceFingerprint(),
    sourceIp: overrides?.sourceIp ?? getCachedSourceIp(),
    userAgent: overrides?.userAgent ?? getClientUserAgent(),
    geoLocation: overrides?.geoLocation ?? getGeoLocation(),
    originalUserId: overrides?.originalUserId ?? null,
  }
}
