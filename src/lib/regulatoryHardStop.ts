/** Detect license / regulatory blocks from Supabase RPC errors. */
export function isRegulatoryHardStop(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error)
  return /REGULATORY_HARD_STOP/i.test(msg)
}

export function regulatoryHardStopMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : 'Regulatory hard stop'
  const match = raw.match(/REGULATORY_HARD_STOP:\s*(.+)/i)
  return match?.[1]?.trim() ?? 'Customer license has expired. Conversion is blocked.'
}
