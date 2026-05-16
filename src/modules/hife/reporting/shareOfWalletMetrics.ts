import type { Json } from '../../../types/database'
import type { PharmacySummarySnap } from '../dailyFlow/buildEveningRollup'

export type ShareOfWalletMetrics = {
  pharmacy_visits_in_window: number
  orders_captured: number
  competitor_presence_visits: number
  /** Orders ÷ pharmacy touches — shelf conversion proxy */
  order_conversion_pct: number | null
  /** Visits with competitor shelf/promo signals ÷ pharmacy touches */
  competitor_pressure_pct: number | null
  /** When competitor signals exist: orders ÷ those visits (win rate under pressure) */
  wallet_share_vs_competition_pct: number | null
}

function hasCompetitorPresence(snap: PharmacySummarySnap): boolean {
  const ca = snap.competitor_activity
  if (!ca) return false
  if (ca.competitor_products_available === true) return true
  if (Array.isArray(ca.competitor_products) && ca.competitor_products.length > 0) return true
  if (ca.promotions === true) return true
  if (ca.notes?.trim()) return true
  return false
}

/** Share-of-wallet proxies from pharmacy smart-visit snapshots (orders vs competitor visibility). */
export function accumulateShareOfWallet(rows: { summary_snapshot: Json | null }[]): ShareOfWalletMetrics {
  const n = rows.length
  let orders = 0
  let competitorPresence = 0

  for (const row of rows) {
    const snap = (row.summary_snapshot ?? {}) as PharmacySummarySnap
    if (snap.order_taken === true) orders += 1
    if (hasCompetitorPresence(snap)) competitorPresence += 1
  }

  return {
    pharmacy_visits_in_window: n,
    orders_captured: orders,
    competitor_presence_visits: competitorPresence,
    order_conversion_pct: n === 0 ? null : Math.min(100, Math.round((orders / n) * 100)),
    competitor_pressure_pct: n === 0 ? null : Math.min(100, Math.round((competitorPresence / n) * 100)),
    wallet_share_vs_competition_pct:
      competitorPresence === 0 ? null : Math.min(100, Math.round((orders / competitorPresence) * 100)),
  }
}
