import type { Json } from '../../types/database'

export type AuditActionType =
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'READ'
  | 'EXPORT'
  | 'LOGIN'
  | 'LOGOUT'

/** @deprecated Use AuditActionType */
export type AuditAction = AuditActionType

export type AuditModule = 'ERP' | 'CRM' | 'FIN' | 'OPS' | 'HR' | 'SYS'

export type AuditSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export interface AuditGeoLocation {
  country?: string
  region?: string
  city?: string
  latitude?: number
  longitude?: number
}

export interface AuditContextSnapshot {
  sessionId: string | null
  correlationId: string
  deviceFingerprint: string | null
  sourceIp: string | null
  userAgent: string | null
  geoLocation: AuditGeoLocation | null
  originalUserId: string | null
}

export interface AuditEventInput {
  action: AuditActionType
  tableName: string
  recordId: string
  module?: AuditModule
  severity?: AuditSeverity
  payloadBefore?: Record<string, unknown> | null
  payloadAfter?: Record<string, unknown> | null
  recordCount?: number
  resourceLabel?: string
  userId?: string | null
  context?: Partial<AuditContextSnapshot>
}

export interface WithAuditOptions<TBefore = Record<string, unknown>> {
  action: AuditActionType
  module: AuditModule
  tableName: string
  recordId: string
  resourceLabel?: string
  severity?: AuditSeverity
  /** Load state before mutation (for UPDATE/DELETE). */
  loadBefore?: () => Promise<TBefore | null>
  /** Optional row count for READ/EXPORT anomaly scoring. */
  recordCount?: number
}

export type AppendAuditRpcPayload = {
  p_action: AuditActionType
  p_table_name: string
  p_record_id: string
  p_payload_before?: Json
  p_payload_after?: Json
  p_module?: AuditModule
  p_severity?: AuditSeverity
  p_record_count?: number
  p_resource_label?: string
  p_session_id?: string
  p_device_fingerprint?: string
  p_source_ip?: string
  p_user_agent?: string
  p_geo_location?: Json
  p_correlation_id?: string
  p_original_user_id?: string
}
