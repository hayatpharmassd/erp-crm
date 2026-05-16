import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { formatCurrency } from '@/lib/utils'

type LeakageRow = {
  sku_id: string
  brand_name: string
  avg_sell_price: number
  restock_cost: number
  leakage_per_unit: number
  leakage_usd: number
  qty_sold: number
  margin_gap_pct: number
}

export default function ProfitLeakageAlert() {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.gamification.profitLeakage(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_profit_leakage_alerts', { p_limit: 8 })
      if (error) throw error
      return row as { alerts: LeakageRow[] }
    },
    staleTime: 60_000,
  })

  const alerts = data?.alerts ?? []
  if (isLoading || alerts.length === 0) return null

  const totalLeak = alerts.reduce((s, a) => s + Number(a.leakage_usd), 0)

  return (
    <section className="rounded-xl border-2 border-amber-300 bg-amber-50/90 p-4">
      <div className="flex items-start gap-2 mb-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <h2 className="text-sm font-semibold text-amber-900">Profit leakage alert</h2>
          <p className="text-xs text-amber-800 mt-0.5">
            Items sold below replacement (FEFO restock) cost in the last 30 days — est.{' '}
            {formatCurrency(totalLeak, 'USD')} margin bleed.
          </p>
        </div>
      </div>
      <ul className="space-y-2 max-h-40 overflow-y-auto text-sm">
        {alerts.slice(0, 5).map((a) => (
          <li key={a.sku_id} className="flex justify-between gap-2 border-b border-amber-200/60 pb-1.5 last:border-0">
            <span className="font-medium truncate">{a.brand_name}</span>
            <span className="text-amber-900 tabular-nums shrink-0">
              sell {formatCurrency(a.avg_sell_price, 'USD')} &lt; cost {formatCurrency(a.restock_cost, 'USD')}
            </span>
          </li>
        ))}
      </ul>
      <Link
        to="/finance/price-optimizer"
        className="inline-block mt-3 text-xs font-medium text-amber-900 hover:underline"
      >
        Open price optimizer →
      </Link>
    </section>
  )
}
