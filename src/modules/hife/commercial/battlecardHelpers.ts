import type { Json } from '@/types/database'

/** Normalize clinical_proof_points JSON to display lines */
export function parseClinicalProofLines(raw: Json | null | undefined): string[] {
  if (raw == null) return []
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim())
      continue
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const o = item as Record<string, unknown>
      const title = typeof o.title === 'string' ? o.title.trim() : ''
      const point = typeof o.point === 'string' ? o.point.trim() : ''
      const single = typeof o.text === 'string' ? o.text.trim() : ''
      if (point) {
        out.push(title ? `${title}: ${point}` : point)
      } else if (single) {
        out.push(title ? `${title}: ${single}` : single)
      }
    }
  }
  return out
}

/** Lookup objection rebuttal from battlecard.objection_responses object */
export function getObjectionRebuttal(raw: Json | null | undefined, objectionKey: string): string | null {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const v = (raw as Record<string, unknown>)[objectionKey]
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length ? t : null
}
