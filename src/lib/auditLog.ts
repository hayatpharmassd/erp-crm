import { AuditLogger } from './audit/AuditLogger'
import { maskSensitiveData } from './audit/maskSensitiveData'
import { moduleForTable } from './audit/moduleMap'
import type { AuditActionType } from './audit/types'

/**
 * @deprecated Prefer AuditLogger.log — kept for existing call sites.
 */
export async function writeAuditLog(
  tableName: string,
  recordId: string,
  action: AuditActionType,
  oldData: Record<string, unknown> | null,
  newData: Record<string, unknown> | null,
  performedBy: string | null,
) {
  await AuditLogger.log({
    action,
    tableName,
    recordId,
    module: moduleForTable(tableName),
    payloadBefore: oldData ? maskSensitiveData(oldData) : null,
    payloadAfter: newData ? maskSensitiveData(newData) : null,
    userId: performedBy,
    resourceLabel: `${action} ${tableName}`,
  })
}

export { AuditLogger, withAudit, maskSensitiveData } from './audit'
