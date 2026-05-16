import type { AuditGeoLocation } from './types'

const GEO_CACHE_KEY = 'audit_geo_location'
const IP_CACHE_KEY = 'audit_client_ip'
const CACHE_TTL_MS = 6 * 60 * 60 * 1000

interface GeoCache {
  at: number
  geo: AuditGeoLocation
  ip: string | null
}

function readCache(): GeoCache | null {
  try {
    const raw = sessionStorage.getItem(GEO_CACHE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as GeoCache
    if (Date.now() - parsed.at > CACHE_TTL_MS) return null
    return parsed
  } catch {
    return null
  }
}

function writeCache(geo: AuditGeoLocation, ip: string | null): void {
  try {
    const payload: GeoCache = { at: Date.now(), geo, ip }
    sessionStorage.setItem(GEO_CACHE_KEY, JSON.stringify(payload))
    if (ip) sessionStorage.setItem(IP_CACHE_KEY, ip)
  } catch {
    /* ignore */
  }
}

/**
 * Resolve client public IP + coarse geo via ip-api.com (no API key; dev-friendly).
 * Falls back gracefully when offline or rate-limited.
 */
export async function refreshClientGeoLocation(): Promise<{
  geo: AuditGeoLocation | null
  sourceIp: string | null
}> {
  const cached = readCache()
  if (cached) {
    return { geo: cached.geo, sourceIp: cached.ip }
  }

  try {
    const res = await fetch('https://ipwho.is/', {
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return { geo: null, sourceIp: null }

    const data = (await res.json()) as {
      success?: boolean
      ip?: string
      country?: string
      region?: string
      city?: string
      latitude?: number
      longitude?: number
    }

    if (!data.success) {
      return { geo: null, sourceIp: null }
    }

    const geo: AuditGeoLocation = {
      country: data.country,
      region: data.region,
      city: data.city,
      latitude: data.latitude,
      longitude: data.longitude,
    }
    const ip = data.ip ?? null
    writeCache(geo, ip)
    return { geo, sourceIp: ip }
  } catch {
    return { geo: null, sourceIp: null }
  }
}

export function getCachedGeoLocation(): AuditGeoLocation | null {
  return readCache()?.geo ?? null
}

export function getCachedSourceIp(): string | null {
  try {
    return sessionStorage.getItem(IP_CACHE_KEY) ?? readCache()?.ip ?? null
  } catch {
    return null
  }
}
