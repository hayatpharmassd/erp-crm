import { isRegulatoryApproved, isWatchlistProduct } from './regulatoryKillSwitch'
import type { PipelineProduct, PipelineRowView } from './regulatoryPipelineTypes'

/** Highlight rows pending longer than 12 months (DFCA silence tracker). */
export const PIPELINE_TWELVE_MONTH_DAYS = 365

/** Legacy alias — same threshold as twelve-month silence. */
export const PIPELINE_OVERDUE_DAYS = PIPELINE_TWELVE_MONTH_DAYS

export function enrichPipelineRow(product: PipelineProduct): PipelineRowView {
  const submitted = new Date(product.submissionDate)
  const now = new Date()
  const daysSinceSubmission = Math.max(
    0,
    Math.floor((now.getTime() - submitted.getTime()) / (1000 * 60 * 60 * 24)),
  )
  const monthsSinceSubmission = Math.floor(daysSinceSubmission / 30.44)

  const isCriticalDelay =
    isWatchlistProduct(product) && !isRegulatoryApproved(product.approvalStatus)

  const isOverTwelveMonths =
    !isRegulatoryApproved(product.approvalStatus) &&
    daysSinceSubmission > PIPELINE_TWELVE_MONTH_DAYS

  const isOverOneYear = isOverTwelveMonths

  return {
    ...product,
    submissionDateDisplay: submitted.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }),
    daysSinceSubmission,
    monthsSinceSubmission,
    isCriticalDelay,
    isOverTwelveMonths,
    isOverOneYear,
    delayLabel: isOverTwelveMonths
      ? `${daysSinceSubmission} DAYS — 12+ MO SILENCE`
      : isCriticalDelay
        ? 'CRITICAL DELAY'
        : null,
  }
}

export function pipelineSummary(rows: PipelineRowView[]) {
  return {
    total: rows.length,
    critical: rows.filter((r) => r.isCriticalDelay).length,
    overTwelveMonths: rows.filter((r) => r.isOverTwelveMonths).length,
    approved: rows.filter((r) => r.approvalStatus === 'Approved').length,
    annexIiMissing: rows.filter((r) => r.annexIiRaw?.toLowerCase() !== 'yes').length,
  }
}
