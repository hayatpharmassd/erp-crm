import { supabase } from '../supabase'
import { AuditLogger } from './AuditLogger'
import { refreshClientGeoLocation } from './geoLocation'
import { beginAuditCorrelation } from './auditContext'

/** Refresh IP/geo then write LOGIN audit (call after successful signInWithPassword). */
export async function recordLoginAudit(userId: string, meta?: Record<string, unknown>): Promise<void> {
  const { geo, sourceIp } = await refreshClientGeoLocation()
  beginAuditCorrelation()
  await AuditLogger.log({
    action: 'LOGIN',
    tableName: 'auth',
    recordId: userId,
    module: 'SYS',
    severity: 'MEDIUM',
    payloadAfter: {
      event: 'login_success',
      ...meta,
    },
    userId,
    context: {
      geoLocation: geo,
      sourceIp,
    },
  })
}

/** Write LOGOUT audit (cached geo only — must not block sign-out). */
export async function recordLogoutAudit(userId: string): Promise<void> {
  try {
    await AuditLogger.log({
      action: 'LOGOUT',
      tableName: 'auth',
      recordId: userId,
      module: 'SYS',
      severity: 'MEDIUM',
      payloadAfter: { event: 'logout' },
      userId,
    })
  } catch {
    /* best-effort — do not block sign-out */
  }
}

/** Log failed credential attempt (works without authenticated session). */
export async function recordFailedLoginAudit(identifier: string): Promise<void> {
  try {
    await supabase.rpc('log_auth_event_failed', { p_identifier: identifier.trim() })
  } catch {
    /* best-effort */
  }
}
