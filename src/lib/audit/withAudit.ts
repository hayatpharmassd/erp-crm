import { AuditLogger } from './AuditLogger'
import type { WithAuditOptions } from './types'

/** Shorthand for AuditLogger.wrap — use around financial / sensitive mutations. */
export function withAudit<T, TBefore extends Record<string, unknown> = Record<string, unknown>>(
  options: WithAuditOptions<TBefore>,
  fn: () => Promise<T>,
): Promise<T> {
  return AuditLogger.wrap(options, fn)
}
