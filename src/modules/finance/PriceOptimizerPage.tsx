import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Brain, TrendingDown, TrendingUp, AlertTriangle } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn, formatCurrency } from '@/lib/utils'

type Recommendation = {
  sku_id: string
  brand_name: string
  recommendation_type: 'price_up' | 'promotional_discount' | 'risk_adjusted'
  inventory_velocity: number
  stock_level_lsu: number
  landed_cost: number
  list_price: number
  days_of_supply: number
  suggested_adjustment_pct: number
  suggested_unit_price: number
  forex_slide_pct: number
  forex_risk_adjusted: boolean
  rationale: string
}

type Payload = {
  forex_slide_pct: number
  forex_risk_window_hours: number
  recommendations: Recommendation[]
}

const TYPE_STYLE: Record<
  Recommendation['recommendation_type'],
  { label: string; cls: string; icon: typeof TrendingUp }
> = {
  price_up: { label: 'Price up', cls: 'text-[#31C48D] bg-[#31C48D]/10 border-[#31C48D]/30', icon: TrendingUp },
  promotional_discount: {
    label: 'Promotional discount',
    cls: 'text-amber-700 bg-amber-50 border-amber-200',
    icon: TrendingDown,
  },
  risk_adjusted: {
    label: 'Risk-adjusted',
    cls: 'text-[#F06292] bg-[#F06292]/10 border-[#F06292]/30',
    icon: AlertTriangle,
  },
}

export default function PriceOptimizerPage() {
  const [filter, setFilter] = useState<'all' | Recommendation['recommendation_type']>('all')

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.finance.priceOptimizer(),
    queryFn: async (): Promise<Payload> => {
      const { data: row, error } = await wholesaleDb.rpc('get_ai_price_recommendations', { p_limit: 80 })
      if (error) throw error
      return row as Payload
    },
    refetchInterval: 60_000,
  })

  const recs = (data?.recommendations ?? []).filter(
    (r) => filter === 'all' || r.recommendation_type === filter,
  )

  return (
    <div className="min-h-full space-y-5" style={{ background: '#F7F9FB' }}>
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Finance · AI</p>
        <h1 className="text-2xl font-semibold text-[#1F2937] flex items-center gap-2">
          <Brain className="w-7 h-7 text-[#31C48D]" />
          Price optimizer
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Velocity vs stock vs landed cost — with forex slide buffer when SSP moves more than 3% in 48 hours.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner size="md" />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Forex slide (48h)</p>
              <p
                className={cn(
                  'text-2xl font-bold mt-1 tabular-nums',
                  (data?.forex_slide_pct ?? 0) > 3 ? 'text-[#F06292]' : 'text-[#1F2937]',
                )}
              >
                {(data?.forex_slide_pct ?? 0).toFixed(1)}%
              </p>
              {(data?.forex_slide_pct ?? 0) > 3 ? (
                <p className="text-xs text-[#F06292] mt-1">Risk-adjusted pricing active</p>
              ) : null}
            </div>
            <div className={erpCardCls + ' text-left sm:col-span-2'}>
              <p className={erpMetricLabelCls}>Signals</p>
              <p className="text-sm mt-1 text-[#6B7280]">
                {data?.recommendations?.length ?? 0} SKUs flagged — price up for runners, discounts for stagnant stock.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {(['all', 'price_up', 'promotional_discount', 'risk_adjusted'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium capitalize',
                  filter === f ? 'border-[#31C48D] bg-[#31C48D]/10' : 'border-[#E0E3E6] bg-white',
                )}
              >
                {f === 'all' ? 'All' : TYPE_STYLE[f].label}
              </button>
            ))}
          </div>

          <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#E0E3E6' }}>
            {recs.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#6B7280]">No recommendations for this filter.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-[#6B7280]">
                    <th className="px-4 py-2">SKU</th>
                    <th className="px-4 py-2">Signal</th>
                    <th className="px-4 py-2 text-right">Velocity/d</th>
                    <th className="px-4 py-2 text-right">Stock LSU</th>
                    <th className="px-4 py-2 text-right">Days cover</th>
                    <th className="px-4 py-2 text-right">Suggest price</th>
                  </tr>
                </thead>
                <tbody>
                  {recs.map((r) => {
                    const style = TYPE_STYLE[r.recommendation_type]
                    const Icon = style.icon
                    return (
                      <tr key={r.sku_id} className="border-b border-[#F7F9FB] hover:bg-[#F7F9FB]/80">
                        <td className="px-4 py-3">
                          <p className="font-medium">{r.brand_name}</p>
                          <p className="text-[10px] text-[#6B7280]">{r.rationale}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
                              style.cls,
                            )}
                          >
                            <Icon className="w-3 h-3" />
                            {style.label}
                            {r.suggested_adjustment_pct !== 0 ? (
                              <span className="font-mono">
                                {r.suggested_adjustment_pct > 0 ? '+' : ''}
                                {r.suggested_adjustment_pct}%
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {r.inventory_velocity.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {r.stock_level_lsu.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {r.days_of_supply >= 9999 ? '—' : r.days_of_supply}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <p className="font-semibold tabular-nums">
                            {formatCurrency(r.suggested_unit_price, 'USD')}
                          </p>
                          <p className="text-[10px] text-[#6B7280]">Cost {formatCurrency(r.landed_cost, 'USD')}</p>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
