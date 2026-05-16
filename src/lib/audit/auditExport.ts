import { downloadCSV } from '../utils'
import { AuditLogger } from './AuditLogger'
import type { AuditModule } from './types'

export interface AuditExportParams {
  filename: string
  headers: string[]
  rows: (string | number | null | undefined)[][]
  tableName: string
  module?: AuditModule
  resourceLabel?: string
  recordIds?: string[]
}

function logExportAudit(params: AuditExportParams): void {
  const ids =
    params.recordIds ??
    params.rows.map((_, i) => `export-row-${i}`)

  void AuditLogger.logBulkAccess({
    tableName: params.tableName,
    recordIds: ids,
    action: 'EXPORT',
    module: params.module ?? 'ERP',
    resourceLabel: params.resourceLabel ?? `Export ${params.filename}`,
  })
}

/** Append EXPORT audit row only (no file download). */
export function logAuditExport(params: AuditExportParams): void {
  logExportAudit(params)
}

/** Download CSV and append EXPORT audit row (bulk-access anomaly when large). */
export function auditExportCsv(params: AuditExportParams): void {
  logExportAudit(params)
  downloadCSV(params.filename, params.headers, params.rows)
}
