import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { UomTier } from '@/lib/pharmaUnits'

export function useSkuUomTiers(skuId: string | undefined) {
  return useQuery({
    queryKey: ['uom_matrix', skuId],
    enabled: !!skuId,
    queryFn: async (): Promise<UomTier[]> => {
      const { data, error } = await supabase
        .from('unit_conversion_matrix')
        .select('tier_rank, uom_code, display_label, lsu_per_package')
        .eq('sku_id', skuId!)
        .order('tier_rank')
      if (error) throw error
      return (data ?? []).map((r) => ({
        tier_rank: Number(r.tier_rank),
        uom_code: String(r.uom_code),
        display_label: String(r.display_label),
        lsu_per_package: Number(r.lsu_per_package),
      }))
    },
  })
}

export function findPackCartonTiers(tiers: UomTier[]) {
  const pack =
    tiers.find((t) => /^PACK$/i.test(t.uom_code)) ??
    tiers.find((t) => /pack/i.test(t.display_label)) ??
    null
  const carton =
    tiers.find((t) => /^CARTON$/i.test(t.uom_code)) ??
    tiers.find((t) => /carton|box/i.test(t.uom_code)) ??
    tiers.find((t) => /carton|box/i.test(t.display_label)) ??
    null
  const piece = tiers.find((t) => t.tier_rank === 1) ?? tiers[0] ?? null
  return { pack, carton, piece }
}

export function tradeUnitsToLsu(
  packs: number,
  cartons: number,
  packTier: UomTier | null,
  cartonTier: UomTier | null,
): number {
  let lsu = 0
  if (packTier && packs > 0) lsu += packs * packTier.lsu_per_package
  if (cartonTier && cartons > 0) lsu += cartons * cartonTier.lsu_per_package
  return lsu
}

export function lsuToTradeUnits(
  lsu: number,
  packTier: UomTier | null,
  cartonTier: UomTier | null,
): { packs: number; cartons: number; pieces: number } {
  let remaining = lsu
  let cartons = 0
  let packs = 0

  if (cartonTier && cartonTier.lsu_per_package > 0) {
    cartons = Math.floor(remaining / cartonTier.lsu_per_package)
    remaining -= cartons * cartonTier.lsu_per_package
  }
  if (packTier && packTier.lsu_per_package > 0) {
    packs = Math.floor(remaining / packTier.lsu_per_package)
    remaining -= packs * packTier.lsu_per_package
  }

  return { packs, cartons, pieces: Math.max(0, remaining) }
}
