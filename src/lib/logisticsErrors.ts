export function isColdChainViolation(error: unknown): boolean {
  const msg =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error)
  return /GDP_COLD_CHAIN_VIOLATION|GDP_CALIBRATION_EXPIRED/i.test(msg)
}

export function logisticsViolationMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : 'Compliance violation'
  return raw.replace(/^GDP_[A-Z_]+:\s*/i, '').trim()
}
