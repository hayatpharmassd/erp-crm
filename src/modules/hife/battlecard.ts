/** Architecture §1.2 — strategy scripting from psychographic scores (server mirrors this in views). */
export function generateDetailingStrategy(
  hustleIndex: number | null | undefined,
  academicPride: number | null | undefined,
): string {
  if ((academicPride ?? 0) >= 4) {
    return 'Detailing strategy: Lead with clinical whitepapers.'
  }
  if ((hustleIndex ?? 0) > 3) {
    return 'Detailing strategy: Lead with stock reliability and authentic seal.'
  }
  return 'Detailing strategy: Balanced clinical and supply message.'
}
