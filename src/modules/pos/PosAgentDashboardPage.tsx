import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Plus, Lock, Clock, ShoppingBag } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls, ERP_RECEIVABLES } from '@/lib/erpTheme'
import { cn, formatCurrency, formatDateTime } from '@/lib/utils'
import DailyRateLockModal from '@/components/commercial/DailyRateLockModal'
import type { PosCurrencyGuard } from '@/lib/commercial/usePosCurrencyGuard'
import './posPulse.css'

type PendingOrder = {
  order_ref: string
  status: string
  total_amount: number
  currency: string
  created_at: string
  customer_name: string
  invoice_number: string
}

export default function PosAgentDashboardPage() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: queryKeys.pos.agentDashboard(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_pos_agent_dashboard')
      if (error) throw error
      return row as {
        currency_guard: PosCurrencyGuard
        pending_payments_count: number
        pending_orders: PendingOrder[]
      }
    },
    refetchInterval: 8_000,
  })

  const guard = data?.currency_guard
  const locked = guard?.locked_rate ?? 0
  const blocked = guard && !guard.sales_allowed

  return (
    <div className="min-h-full space-y-5" style={{ background: '#F7F9FB' }}>
      {guard && !guard.sales_allowed ? (
        <DailyRateLockModal guard={guard} onUnlocked={() => void refetch()} />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">POS Agent</p>
          <h1 className="text-2xl font-semibold text-[#1F2937]">Sales desk</h1>
        </div>
        <div className="flex items-center gap-2 rounded-xl border bg-white px-4 py-2 shadow-sm" style={{ borderColor: '#E0E3E6' }}>
          <Lock className="w-4 h-4 text-[#31C48D]" />
          <div>
            <p className={erpMetricLabelCls}>Locked rate</p>
            <p className="font-mono font-semibold text-sm">
              {locked > 0 ? `${locked.toLocaleString()} SSP/USD` : '—'}
            </p>
          </div>
        </div>
        <Button
          size="lg"
          className="h-14 px-8 text-base font-semibold bg-[#31C48D] hover:bg-[#2aa87a] text-white shadow-lg"
          disabled={blocked}
          asChild
        >
          <Link to="/sales/quick-invoice?gate=1">
            <Plus className="w-5 h-5 mr-2" />
            NEW SALE
          </Link>
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner size="md" /></div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className={cn(erpCardCls, 'text-left')}>
              <p className={erpMetricLabelCls}>Pending payments</p>
              <p className="text-3xl font-bold mt-2" style={{ color: ERP_RECEIVABLES }}>
                {data?.pending_payments_count ?? 0}
              </p>
              <p className="text-[10px] text-[#6B7280] mt-1">At cashier — not yet confirmed</p>
            </div>
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Your open orders today</p>
              <p className="text-3xl font-bold mt-2 text-[#1F2937]">{data?.pending_orders?.length ?? 0}</p>
            </div>
          </div>

          <div className="rounded-xl border bg-white overflow-hidden shadow-sm" style={{ borderColor: '#E0E3E6' }}>
            <div className="px-4 py-3 border-b flex items-center gap-2 text-sm font-semibold text-[#1F2937]">
              <Clock className="w-4 h-4" />
              Orders awaiting cashier
            </div>
            {!data?.pending_orders?.length ? (
              <p className="text-sm text-[#6B7280] p-8 text-center">No pending orders — start a new sale.</p>
            ) : (
              <ul className="divide-y">
                {data.pending_orders.map((o) => (
                  <li
                    key={o.order_ref}
                    className={cn(
                      'px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm',
                      o.status === 'awaiting_payment' ? 'pos-status-awaiting' : '',
                    )}
                  >
                    <div>
                      <p className="font-medium">{o.customer_name}</p>
                      <p className="text-[10px] font-mono text-[#6B7280]">
                        {o.order_ref} · {o.invoice_number}
                      </p>
                      <p className="text-[10px] text-[#6B7280]">{formatDateTime(o.created_at)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">{formatCurrency(o.total_amount, o.currency)}</p>
                      <span
                        className={cn(
                          'text-[10px] uppercase font-semibold',
                          o.status === 'awaiting_payment' ? 'text-[#F06292]' : 'text-amber-600',
                        )}
                      >
                        {o.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Button variant="outline" size="sm" asChild>
            <Link to="/sales/quick-invoice?gate=1">
              <ShoppingBag className="w-4 h-4 mr-1.5" />
              Gate sale (cashier handoff)
            </Link>
          </Button>
        </>
      )}
    </div>
  )
}
