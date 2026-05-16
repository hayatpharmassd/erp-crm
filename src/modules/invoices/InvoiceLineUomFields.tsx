import { useEffect, useMemo, useState } from 'react'
import { useSkuUomTiers, findPackCartonTiers, lsuToTradeUnits, tradeUnitsToLsu } from './useSkuUomTiers'

interface Props {
  skuId: string
  quantityLsu: number
  onQuantityLsuChange: (lsu: number) => void
}

/** Packs/cartons: whole numbers only. Pieces (LSU remainder): read-only. */
export default function InvoiceLineUomFields({ skuId, quantityLsu, onQuantityLsuChange }: Props) {
  const { data: tiers = [] } = useSkuUomTiers(skuId)
  const { pack, carton, piece } = useMemo(() => findPackCartonTiers(tiers), [tiers])

  const [packs, setPacks] = useState(0)
  const [cartons, setCartons] = useState(0)

  useEffect(() => {
    const { packs: p, cartons: c } = lsuToTradeUnits(quantityLsu, pack, carton)
    setPacks(p)
    setCartons(c)
  }, [quantityLsu, pack, carton])

  const pieces = useMemo(() => {
    if (!piece) return quantityLsu
    return lsuToTradeUnits(quantityLsu, pack, carton).pieces
  }, [quantityLsu, pack, carton, piece])

  function emit(nextPacks: number, nextCartons: number) {
    const lsu = tradeUnitsToLsu(nextPacks, nextCartons, pack, carton)
    onQuantityLsuChange(lsu > 0 ? lsu : 0)
  }

  if (!pack && !carton) {
    return (
      <div>
        <label className="text-[10px] uppercase text-muted-foreground">Qty LSU</label>
        <input
          type="number"
          min="0"
          step="1"
          readOnly
          value={Math.round(quantityLsu) || ''}
          className="mt-0.5 w-full rounded border bg-[#F7F9FB] px-2 py-1.5 text-sm tabular-nums"
          title="Configure unit_conversion_matrix for pack/carton entry"
        />
      </div>
    )
  }

  const pieceLabel = piece?.display_label ?? 'Pieces'

  return (
    <>
      {carton ? (
        <div>
          <label className="text-[10px] uppercase text-muted-foreground">Cartons</label>
          <input
            type="number"
            min="0"
            step="1"
            value={cartons || ''}
            onChange={(e) => {
              const v = Math.max(0, Math.floor(parseFloat(e.target.value) || 0))
              setCartons(v)
              emit(packs, v)
            }}
            className="mt-0.5 w-full rounded border px-2 py-1.5 text-sm tabular-nums"
          />
        </div>
      ) : null}
      {pack ? (
        <div>
          <label className="text-[10px] uppercase text-muted-foreground">Packs</label>
          <input
            type="number"
            min="0"
            step="1"
            value={packs || ''}
            onChange={(e) => {
              const v = Math.max(0, Math.floor(parseFloat(e.target.value) || 0))
              setPacks(v)
              emit(v, cartons)
            }}
            className="mt-0.5 w-full rounded border px-2 py-1.5 text-sm tabular-nums"
          />
        </div>
      ) : null}
      <div>
        <label className="text-[10px] uppercase text-muted-foreground">{pieceLabel}</label>
        <input
          type="number"
          readOnly
          value={pieces > 0 ? pieces : ''}
          className="mt-0.5 w-full rounded border bg-[#F7F9FB] px-2 py-1.5 text-sm tabular-nums text-[#6B7280]"
          title="Read-only — derived from packs/cartons in LSU"
        />
      </div>
    </>
  )
}
