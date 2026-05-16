import { clientRandomUUID } from '@/lib/utils'

/** Short GxP export trace id for PDF/Excel footers. */
export function newGxpAuditId(): string {
  const raw = clientRandomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
  return `GXP-${raw}`
}
