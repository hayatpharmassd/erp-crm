/**
 * GS1-style packaging display: quantities are stored in Lowest Saleable Units (LSU)
 * while UOM tiers describe human-readable blister/box multiples.
 */

export interface UomTier {
  tier_rank: number
  uom_code: string
  display_label: string
  lsu_per_package: number
}

/**
 * Largest-pack-first greedy breakdown (e.g. 1050 LSU → "10 Box · 5 Blister").
 */
export function bundleLsuForDisplay(baseUnits: number | null | undefined, tiers: UomTier[]): string | null {
  const q = Number(baseUnits)
  if (!Number.isFinite(q) || q <= 0) return null
  const sorted = [...tiers].filter((t) => t.lsu_per_package > 0).sort((a, b) => b.lsu_per_package - a.lsu_per_package)
  if (!sorted.length) return null

  let remaining = q
  const chunks: string[] = []
  const eps = 1e-6

  for (const tier of sorted) {
    const k = tier.lsu_per_package
    if (remaining + eps < k) continue
    const whole = Math.floor(remaining / k + eps)
    if (whole >= 1) {
      chunks.push(`${whole.toLocaleString()} ${tier.display_label}`)
      remaining -= whole * k
      if (remaining <= eps) break
    }
  }

  const lsuTier = [...tiers].sort((a, b) => a.tier_rank - b.tier_rank)[0]
  if (remaining > eps && lsuTier) {
    const r =
      Math.abs(remaining - Math.round(remaining)) < eps ? Math.round(remaining) : Number(remaining.toFixed(2))
    chunks.push(`${r} ${lsuTier.display_label}`)
  }

  return chunks.length ? chunks.join(' · ') : `${q.toLocaleString()} LSU`
}

/**
 * Single largest tier headline (e.g. "10.5 Box" from total LSU / lsu_per_box).
 */
export function bundleLsuAsLargestOnly(baseUnits: number | null | undefined, tiers: UomTier[]): string | null {
  const q = Number(baseUnits)
  if (!Number.isFinite(q) || q <= 0 || !tiers.length) return null
  const top = [...tiers].sort((a, b) => b.lsu_per_package - a.lsu_per_package)[0]
  const k = top.lsu_per_package
  if (!(k > 0)) return null
  const packs = q / k
  const decimals = packs >= 10 ? 1 : Math.abs(packs - Math.round(packs)) < 1e-6 ? 0 : 2
  const shown = decimals === 0 ? Math.round(packs).toString() : packs.toFixed(decimals)
  return `${shown} ${top.display_label}`
}
