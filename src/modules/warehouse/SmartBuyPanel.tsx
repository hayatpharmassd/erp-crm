import { useQuery } from '@tanstack/react-query'
import { ShoppingCart, TrendingUp } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { ERP_POSITIVE, erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'
import WarehouseQtyDisplay from './WarehouseQtyDisplay'

type SmartBuyRow = {
  sku_id: string
  brand_name: string
  on_hand_lsu: number
  min_qty_lsu: number
  qty_last_30d: number
  qty_prev_30d: number
  velocity_trend_pct: number
  suggested_purchase_lsu: number
  daily_velocity_lsu: number
}

interface Props {
  className?: string
  maxRows?: number
}

/** SKUs below reorder with rising 30-day velocity — suggested 60-day cover. */
export default function SmartBuyPanel({ className, maxRows = 6 }: Props) {
  const { data: rows = [], isLoading, isError } = useQuery({
    queryKey: ['smart_buy_suggestions'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_smart_buy_suggestions')
      if (error) throw error
      return (data ?? []) as SmartBuyRow[]
    },
    staleTime: 120_000,
  })

  const visible = rows.slice(0, maxRows)

  return (
    <section
      className={cn(
        erpCardCls,
        'p-5 text-left border border-[#E0E3E6] bg-white',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-[#1F2937] flex items-center gap-2">
            <ShoppingCart className="w-4 h-4" style={{ color: ERP_POSITIVE }} />
            Smart Buy
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Below reorder with increasing sales velocity — purchase qty to cover ~60 days.
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="py-6 flex justify-center">
          <Spinner size="md" />
        </div>
      ) : isError ? (
        <p className="text-sm text-red-600">Could not load procurement suggestions.</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-[#6B7280] rounded-lg bg-[#F7F9FB] border border-[#E0E3E6] px-3 py-4 text-center">
          No rising-velocity SKUs below reorder level right now.
        </p>
      ) : (
        <ul className="divide-y divide-[#E0E3E6]">
          {visible.map((row) => (
            <li key={row.sku_id} className="py-3 flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm text-[#1F2937] truncate">{row.brand_name}</p>
                <p className="text-xs text-[#6B7280] mt-0.5 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" style={{ color: ERP_POSITIVE }} />
                  +{Number(row.velocity_trend_pct).toFixed(0)}% vs prior 30d ·{' '}
                  {Number(row.daily_velocity_lsu).toFixed(1)} LSU/day
                </p>
                <p className="text-xs text-[#6B7280] mt-1">
                  On hand:{' '}
                  <WarehouseQtyDisplay skuId={row.sku_id} quantityLsu={Number(row.on_hand_lsu)} />
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className={erpMetricLabelCls}>Buy</p>
                <p className="text-lg font-semibold tabular-nums" style={{ color: ERP_POSITIVE }}>
                  {Math.ceil(Number(row.suggested_purchase_lsu)).toLocaleString()}
                </p>
                <p className="text-[10px] text-[#6B7280]">LSU</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows.length > maxRows ? (
        <p className="text-xs text-[#6B7280] mt-3 text-center">
          +{rows.length - maxRows} more suggestion(s)
        </p>
      ) : null}
    </section>
  )
}
