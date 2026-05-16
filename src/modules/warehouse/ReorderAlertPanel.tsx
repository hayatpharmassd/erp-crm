import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { Link } from 'react-router-dom'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'
import WarehouseQtyDisplay from './WarehouseQtyDisplay'

type ReorderRow = {
  sku_id: string
  brand_name: string
  min_qty_lsu: number
  on_hand_lsu: number
  shortfall_lsu: number
}

interface Props {
  className?: string
  maxRows?: number
}

/** Admin dashboard: SKUs at or below reorder level (on-hand LSU vs min_qty_lsu). */
export default function ReorderAlertPanel({ className, maxRows = 8 }: Props) {
  const { data: rows = [], isLoading, isError } = useQuery({
    queryKey: ['reorder_stock_alerts'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_reorder_stock_alerts')
      if (error) throw error
      return (data ?? []) as ReorderRow[]
    },
    staleTime: 60_000,
  })

  const visible = rows.slice(0, maxRows)

  return (
    <section
      className={cn(
        erpCardCls,
        'p-5 shadow-sm border border-[#E0E3E6] bg-white',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-[#1F2937] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            Reorder alerts
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            SKUs where on-hand stock is at or below the reorder level.
          </p>
        </div>
        <Link
          to="/warehouse/stock-take"
          className="text-xs font-medium text-[#31C48D] hover:underline shrink-0"
        >
          Stock-take
        </Link>
      </div>

      {isLoading ? (
        <div className="py-6 flex justify-center">
          <Spinner size="md" />
        </div>
      ) : isError ? (
        <p className="text-sm text-red-600">Could not load reorder alerts.</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-[#6B7280] rounded-lg bg-[#F7F9FB] border border-[#E0E3E6] px-3 py-4 text-center">
          All monitored SKUs are above reorder level.
        </p>
      ) : (
        <ul className="divide-y divide-[#E0E3E6]">
          {visible.map((row) => (
            <li key={row.sku_id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-[#1F2937] truncate">{row.brand_name}</span>
              <span className="text-right shrink-0 space-y-0.5">
                <span className="block text-[10px] uppercase tracking-widest text-[#6B7280]">On hand</span>
                <WarehouseQtyDisplay skuId={row.sku_id} quantityLsu={Number(row.on_hand_lsu)} />
                <span className="block text-[10px] text-amber-700 mt-1">
                  Short{' '}
                  <WarehouseQtyDisplay
                    skuId={row.sku_id}
                    quantityLsu={Number(row.shortfall_lsu)}
                    className="inline"
                  />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {rows.length > maxRows ? (
        <p className="text-xs text-[#6B7280] mt-3 text-center">
          +{rows.length - maxRows} more SKU(s) below reorder
        </p>
      ) : null}
    </section>
  )
}
