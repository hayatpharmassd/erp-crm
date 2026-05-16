import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useSkuUomTiers } from '@/modules/invoices/useSkuUomTiers'
import { formatWarehouseQtyFromLsu } from '@/lib/warehouseUnits'
import { cn } from '@/lib/utils'
import Spinner from '@/components/ui/Spinner'

interface Props {
  skuId: string
  quantityLsu: number
  className?: string
  /** When false, show plain LSU (no tiers loaded). */
  warehouseMode?: boolean
}

/** Warehouse floor: packs/cartons only. Tooltip = pharmacist LSU / piece detail. */
export default function WarehouseQtyDisplay({
  skuId,
  quantityLsu,
  className,
  warehouseMode = true,
}: Props) {
  const { data: tiers = [], isLoading } = useSkuUomTiers(skuId)

  if (isLoading) {
    return <Spinner size="sm" />
  }

  const formatted = formatWarehouseQtyFromLsu(quantityLsu, tiers)

  if (!warehouseMode || (!tiers.length && quantityLsu > 0)) {
    return (
      <span className={cn('font-mono tabular-nums text-sm', className)}>
        {quantityLsu.toLocaleString()} LSU
      </span>
    )
  }

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              'font-mono tabular-nums text-sm text-[#1F2937] underline decoration-dotted decoration-[#E0E3E6] cursor-help',
              className,
            )}
          >
            {formatted.display}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-xs text-xs bg-white border border-[#E0E3E6] text-[#1F2937] shadow-md">
          <p className="font-semibold text-[10px] uppercase tracking-widest text-[#6B7280] mb-1">
            Pharmacist detail
          </p>
          <p>{formatted.pharmacistDetail}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
