/**
 * Reframes raw PM benefit copy as a professional HCP impact statement for field detailing.
 */
export function benefitToImpactStatement(benefit: string): string {
  const raw = benefit.trim().replace(/\s+/g, ' ')
  if (!raw) return ''

  let body = raw.replace(/[.!?]+$/, '').trim()
  if (!body) return ''

  const lowerFirst = body.charAt(0).toLowerCase() + body.slice(1)

  if (/^for your patients\b/i.test(body)) {
    return body.endsWith('.') ? body : `${body}.`
  }

  if (/^(this means|which means|delivering|providing|supporting|helping|reducing|improving|enabling)\b/i.test(body)) {
    const statement = body.charAt(0).toUpperCase() + body.slice(1)
    return statement.endsWith('.') ? statement : `${statement}.`
  }

  return `For your patients, this means ${lowerFirst}.`
}
