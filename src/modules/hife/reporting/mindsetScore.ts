/** Heuristic “Rep mindset” score from weekly narrative depth (wins / challenges). Not ML — calibrated for ops dashboards. */

export function computeRepMindsetScore(wins: string, challenges: string): number {
  const w = wins.trim()
  const c = challenges.trim()
  const body = `${w}\n${c}`.trim()
  if (body.length < 24) return 38

  const words = body.split(/\s+/).filter(Boolean).length
  const sentenceMarks = body.match(/[.!?]+/g)?.length ?? 0
  const sentences = Math.max(1, sentenceMarks + (body.includes('\n') ? 1 : 0))

  const reflectionCue =
    /\b(learned|adjust|reflect|because|therefore|however|although|root cause|next step|plan to)\b/i.test(body)

  let score = 48
  score += Math.min(18, Math.floor(words / 18))
  score += Math.min(14, sentences * 2)
  if (reflectionCue) score += 12
  if (w.length >= 140) score += 5
  if (c.length >= 140) score += 5

  return Math.min(100, Math.max(36, score))
}
