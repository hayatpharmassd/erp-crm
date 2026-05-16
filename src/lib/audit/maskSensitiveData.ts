const SENSITIVE_KEY =
  /password|passwd|secret|token|api[_-]?key|authorization|pin|cvv|cvc|ssn|social[_-]?security/i

const CARD_KEY = /card|credit[_-]?card|card[_-]?number|pan/i

const REDACTED = '[REDACTED]'

function maskCardValue(value: unknown): string {
  if (typeof value !== 'string') return REDACTED
  const digits = value.replace(/\D/g, '')
  if (digits.length < 4) return REDACTED
  return `****${digits.slice(-4)}`
}

/**
 * Recursively mask PII before audit payloads leave the client.
 * Server-side trigger applies the same rules via private.mask_audit_jsonb.
 */
export function maskSensitiveData<T>(value: T): T {
  if (value === null || value === undefined) return value

  if (Array.isArray(value)) {
    return value.map((item) => maskSensitiveData(item)) as T
  }

  if (typeof value === 'object' && value instanceof Date) {
    return value
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(key)) {
        out[key] = REDACTED
      } else if (CARD_KEY.test(key)) {
        out[key] = maskCardValue(val)
      } else if (val !== null && typeof val === 'object') {
        out[key] = maskSensitiveData(val)
      } else {
        out[key] = val
      }
    }
    return out as T
  }

  return value
}

export function diffFieldChanges(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): Array<{ field: string; before: unknown; after: unknown }> {
  if (!before && !after) return []
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  const changes: Array<{ field: string; before: unknown; after: unknown }> = []
  for (const field of keys) {
    const b = before?.[field]
    const a = after?.[field]
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      changes.push({ field, before: b, after: a })
    }
  }
  return changes
}
