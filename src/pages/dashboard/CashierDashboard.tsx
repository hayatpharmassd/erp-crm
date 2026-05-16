import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { supabase } from '../../lib/supabase'
import { useForexStore } from '../../store/useForexStore'
import { formatUSD, formatSSP, todayISO } from '../../lib/utils'

export default function CashierDashboard() {
  const today = todayISO()
  const forexRate = useForexStore((s) => s.forexRate)

  const { data: todayCollections } = useQuery({
    queryKey: ['cashier_today_collections', today],
    queryFn: async () => {
      const { data } = await supabase
        .from('daily_collections')
        .select('submitted_usd, submitted_ssp, net_sales_usd')
        .eq('date', today)
        .is('deleted_at', null)
      return data ?? []
    },
  })

  const totalUSD = todayCollections?.reduce((s, r) => s + (r.submitted_usd ?? 0), 0) ?? 0
  const totalSSP = todayCollections?.reduce((s, r) => s + (r.submitted_ssp ?? 0), 0) ?? 0

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {new Date(today).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Today's Cash (USD)</p>
          <p className="text-2xl font-bold text-emerald-600">{formatUSD(totalUSD)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-5">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Today's Cash (SSP)</p>
          <p className="text-2xl font-bold text-primary">{formatSSP(totalSSP)}</p>
          {forexRate && (
            <p className="text-xs text-muted-foreground mt-1">≈ {formatUSD(totalSSP / forexRate)} at rate {forexRate}</p>
          )}
        </div>
      </div>

      {forexRate && (
        <div className="rounded-xl border border-border bg-card p-4 mb-6">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Today's Exchange Rate</p>
          <p className="text-xl font-bold">1 USD = {forexRate.toLocaleString()} SSP</p>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold mb-3">Quick Actions</h2>
        <div className="flex flex-col gap-2">
          <Button asChild className="w-full">
            <Link to="/collections/daily">View Daily Collections</Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link to="/collections/due">View Due Collections</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
