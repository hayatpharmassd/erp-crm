/** Detect credit-limit blocks from Supabase RPC errors. */
export function isCreditLimitHardStop(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error)
  return /CREDIT_LIMIT_HARD_STOP/i.test(msg)
}

export function creditLimitHardStopMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : 'Credit limit exceeded'
  const match = raw.match(/CREDIT_LIMIT_HARD_STOP:\s*(.+)/i)
  return match?.[1]?.trim() ?? 'Customer outstanding balance exceeds credit limit.'
}
