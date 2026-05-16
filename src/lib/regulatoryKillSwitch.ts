import type { PipelineApprovalStatus, PipelineProduct } from './regulatoryPipelineTypes'

export type RegulatoryScanStop = {
  blocked: true
  brandName: string
  genericName: string
  approvalStatus: PipelineApprovalStatus
  source: string
  daysSinceSubmission: number
  reason: string
}

export type RegulatoryLookup = {
  byGtin: Map<string, PipelineProduct>
  byBatch: Map<string, PipelineProduct>
  watchlist: PipelineProduct[]
}

const WATCHLIST_MARKERS = ['artepharm', 'apdl'] as const

export function isWatchlistProduct(product: PipelineProduct): boolean {
  const blob = `${product.source} ${product.manufacturer}`.toLowerCase()
  return WATCHLIST_MARKERS.some((m) => blob.includes(m))
}

export function isRegulatoryApproved(status: PipelineApprovalStatus): boolean {
  return status === 'Approved'
}

/** Normalize GTIN for map keys (14-digit, no leading-zero ambiguity). */
export function normalizeGtinKey(gtin: string): string[] {
  const digits = gtin.replace(/\D/g, '')
  if (!digits) return []
  const keys = new Set<string>()
  keys.add(digits)
  if (digits.length <= 14) keys.add(digits.padStart(14, '0'))
  if (digits.length === 14) keys.add(digits.replace(/^0+/, '') || '0')
  return [...keys]
}

export function buildRegulatoryLookup(products: PipelineProduct[]): RegulatoryLookup {
  const byGtin = new Map<string, PipelineProduct>()
  const byBatch = new Map<string, PipelineProduct>()
  const watchlist: PipelineProduct[] = []

  for (const product of products) {
    if (!isWatchlistProduct(product) || isRegulatoryApproved(product.approvalStatus)) continue
    watchlist.push(product)

    if (product.gtin?.trim()) {
      for (const key of normalizeGtinKey(product.gtin)) byGtin.set(key, product)
    }
    const batch = product.batchNo?.trim()
    if (batch && batch !== '—') byBatch.set(batch.toLowerCase(), product)
  }

  return { byGtin, byBatch, watchlist }
}

export function checkRegulatoryScanStop(
  lookup: RegulatoryLookup,
  scan: { gtin?: string | null; batch_lot?: string | null },
  now = new Date(),
): RegulatoryScanStop | null {
  let product: PipelineProduct | undefined

  if (scan.gtin) {
    for (const key of normalizeGtinKey(scan.gtin)) {
      const hit = lookup.byGtin.get(key)
      if (hit) {
        product = hit
        break
      }
    }
  }

  if (!product && scan.batch_lot) {
    product = lookup.byBatch.get(scan.batch_lot.trim().toLowerCase())
  }

  if (!product) return null

  const submitted = new Date(product.submissionDate)
  const daysSinceSubmission = Math.max(
    0,
    Math.floor((now.getTime() - submitted.getTime()) / (1000 * 60 * 60 * 24)),
  )

  return {
    blocked: true,
    brandName: product.brandName,
    genericName: product.genericName,
    approvalStatus: product.approvalStatus,
    source: product.source,
    daysSinceSubmission,
    reason: `${product.brandName} (${product.source}) is ${product.approvalStatus} — not cleared for wholesale movement.`,
  }
}
