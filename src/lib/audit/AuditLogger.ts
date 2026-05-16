import { supabase } from '../supabase'
import { clientRandomUUID } from '../utils'
import type { Json } from '../../types/database'
import { buildAuditContext, beginAuditCorrelation } from './auditContext'
import { BULK_READ_THRESHOLD } from './constants'
import { maskSensitiveData } from './maskSensitiveData'
import { moduleForTable } from './moduleMap'
import { recordLoginAudit, recordLogoutAudit } from './recordAuthAudit'
import type {
  AppendAuditRpcPayload,
  AuditActionType,
  AuditEventInput,
  AuditSeverity,
  WithAuditOptions,
} from './types'

function resolveSeverity(
  action: AuditActionType,
  tableName: string,
  recordCount: number | undefined,
  explicit?: AuditSeverity,
): AuditSeverity {
  if (explicit) return explicit
  if (action === 'EXPORT' || action === 'DELETE') return 'HIGH'
  if (action === 'READ' && (recordCount ?? 0) >= BULK_READ_THRESHOLD) return 'HIGH'
  if (action === 'LOGIN' || action === 'LOGOUT') return 'MEDIUM'
  if (
    action === 'UPDATE' &&
    ['accounts', 'transfers', 'payables', 'payroll_runs', 'invoice_payments'].includes(tableName)
  ) {
    return 'MEDIUM'
  }
  return 'LOW'
}

/**
 * Unified forensic audit logger — app-layer events via append_audit_event RPC.
 * DB triggers still capture INSERT/UPDATE/DELETE with server-side masking + hash chain.
 */
export class AuditLogger {
  static async log(input: AuditEventInput): Promise<string | null> {
    const ctx = buildAuditContext(input.context)
    const before = input.payloadBefore
      ? maskSensitiveData(input.payloadBefore)
      : null
    const after = input.payloadAfter ? maskSensitiveData(input.payloadAfter) : null
    const module = input.module ?? moduleForTable(input.tableName)
    const recordCount = input.recordCount
    const severity = resolveSeverity(input.action, input.tableName, recordCount, input.severity)

    const payload: AppendAuditRpcPayload = {
      p_action: input.action,
      p_table_name: input.tableName,
      p_record_id: input.recordId,
      p_payload_before: (before ?? null) as Json,
      p_payload_after: (after ?? null) as Json,
      p_module: module,
      p_severity: severity,
      p_record_count: recordCount ?? undefined,
      p_resource_label: input.resourceLabel,
      p_session_id: ctx.sessionId ?? undefined,
      p_device_fingerprint: ctx.deviceFingerprint ?? undefined,
      p_source_ip: ctx.sourceIp ?? undefined,
      p_user_agent: ctx.userAgent ?? undefined,
      p_geo_location: (ctx.geoLocation ?? null) as Json,
      p_correlation_id: ctx.correlationId,
      p_original_user_id: ctx.originalUserId ?? undefined,
    }

    const { data, error } = await supabase.rpc('append_audit_event', payload as never)
    if (error) throw error
    return data as string | null
  }

  /** Log bulk READ/EXPORT — auto HIGH severity when recordCount >= threshold. */
  static async logBulkAccess(params: {
    tableName: string
    recordIds: string[]
    action?: 'READ' | 'EXPORT'
    module?: AuditEventInput['module']
    resourceLabel?: string
  }): Promise<void> {
    const action = params.action ?? 'READ'
    const count = params.recordIds.length
    await AuditLogger.log({
      action,
      tableName: params.tableName,
      recordId: params.recordIds[0] ?? clientRandomUUID(),
      module: params.module,
      recordCount: count,
      resourceLabel: params.resourceLabel ?? `${action} ${count} rows`,
      payloadAfter: {
        record_count: count,
        sample_ids: params.recordIds.slice(0, 25),
      },
    })
  }

  static async logLogin(userId: string, meta?: Record<string, unknown>): Promise<void> {
    await recordLoginAudit(userId, meta)
  }

  static async logLogout(userId: string): Promise<void> {
    await recordLogoutAudit(userId)
  }

  /**
   * Interceptor: runs fn with a fresh correlation id; logs success/failure for wrapped mutations.
   * DB trigger still writes the row-level change — this adds client context + optional before snapshot.
   */
  /** Push identity/context into the DB session so row triggers attach forensic metadata. */
  static async pushSessionContext(overrides?: Partial<import('./types').AuditContextSnapshot>): Promise<void> {
    const ctx = buildAuditContext(overrides)
    const { error } = await supabase.rpc('set_audit_session_context', {
      p_session_id: ctx.sessionId,
      p_correlation_id: ctx.correlationId,
      p_device_fingerprint: ctx.deviceFingerprint,
      p_user_agent: ctx.userAgent,
      p_source_ip: ctx.sourceIp,
      p_original_user_id: ctx.originalUserId,
    } as never)
    if (error) throw error
  }

  /**
   * Interceptor for sensitive mutations.
   * - Emits a context-rich envelope via append_audit_event (correlation, device, etc.)
   * - DB triggers add row-level payload_before/after + hash chain on the same table
   * Link entries in investigations using request_correlation_id.
   */
  static async wrap<T, TBefore extends Record<string, unknown> = Record<string, unknown>>(
    options: WithAuditOptions<TBefore>,
    fn: () => Promise<T>,
  ): Promise<T> {
    const correlationId = beginAuditCorrelation()

    let payloadBefore: Record<string, unknown> | null = null
    if (options.loadBefore) {
      try {
        const raw = await options.loadBefore()
        payloadBefore = raw ? maskSensitiveData(raw) : null
      } catch {
        payloadBefore = null
      }
    }

    try {
      const result = await fn()
      const afterPayload =
        result !== null && typeof result === 'object'
          ? maskSensitiveData(result as Record<string, unknown>)
          : { status: 'ok' }

      await AuditLogger.log({
        action: options.action,
        tableName: options.tableName,
        recordId: options.recordId,
        module: options.module,
        severity: options.severity,
        payloadBefore,
        payloadAfter: afterPayload,
        recordCount: options.recordCount,
        resourceLabel: options.resourceLabel,
        context: { correlationId },
      })

      return result
    } catch (err) {
      await AuditLogger.log({
        action: options.action,
        tableName: options.tableName,
        recordId: options.recordId,
        module: options.module,
        severity: 'CRITICAL',
        payloadBefore,
        payloadAfter: { error: err instanceof Error ? err.message : String(err) },
        resourceLabel: options.resourceLabel ?? 'mutation_failed',
        context: { correlationId },
      })
      throw err
    }
  }
}
