import type { UomTier } from '@/lib/pharmaUnits'
import { findPackCartonTiers, lsuToTradeUnits } from '@/modules/invoices/useSkuUomTiers'

export interface WarehouseQtyParts {
  /** Main label: packs/cartons only (no loose pieces). */
  display: string
  /** Pharmacist detail: includes LSU / pieces. */
  pharmacistDetail: string
  packs: number
  cartons: number
  pieces: number
}

export function formatWarehouseQtyFromLsu(
  quantityLsu: number,
  tiers: UomTier[],
  baseUnitLabel = 'pieces',
): WarehouseQtyParts {
  const { pack, carton, piece } = findPackCartonTiers(tiers)
  const { packs, cartons, pieces } = lsuToTradeUnits(quantityLsu, pack, carton)
  const pieceLabel = piece?.display_label ?? baseUnitLabel

  const parts: string[] = []
  if (carton && cartons > 0) {
    parts.push(`${cartons} ${carton.display_label}${cartons !== 1 ? 's' : ''}`)
  }
  if (pack && packs > 0) {
    parts.push(`${packs} ${pack.display_label}${packs !== 1 ? 's' : ''}`)
  }

  const display =
    parts.length > 0
      ? parts.join(' · ')
      : quantityLsu > 0
        ? `0 ${pack?.display_label ?? carton?.display_label ?? 'packs'}`
        : '—'

  const pharmacistParts = [...parts]
  if (pieces > 0.0001) {
    pharmacistParts.push(`${pieces % 1 === 0 ? pieces : pieces.toFixed(2)} ${pieceLabel}`)
  }
  const pharmacistDetail =
    pharmacistParts.length > 0
      ? `${pharmacistParts.join(' · ')} (${quantityLsu.toLocaleString()} LSU)`
      : `${quantityLsu.toLocaleString()} LSU`

  return { display, pharmacistDetail, packs, cartons, pieces }
}
