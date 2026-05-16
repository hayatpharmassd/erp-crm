import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Boxes, FileText, Shield, History, TrendingDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { formatCurrency, todayISO } from '@/lib/utils'

export default function PosManagerGodViewPage() {
  const [viewDate, setViewDate] = useState(todayISO())

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.pos.managerGodView(viewDate),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_pos_manager_god_view', {
        p_business_date: viewDate,
      })
      if (error) throw error
      return row as {
        today_stats: {
          gross_sales_usd: number
          net_cash_usd: number
          awaiting_cash: number
          paid_released: number
        }
        archived_registers: Array<{
          business_date: string
          cashier_name: string
          gross_sales_usd: number
          net_cash_usd: number
          status: string
        }>
        currency_guard: { locked_rate: number | null }
        forex_risk: {
          ssp_in_drawer: number
          usd_anchor_in_drawer: number
          weighted_sale_rate: number | null
          locked_rate_today: number | null
          usd_value_at_locked_rate: number
          unrealized_forex_risk_5pct: number
        }
      }
    },
  })

  const stats = data?.today_stats

  return (
    <div className="min-h-full space-y-5" style={{ background: '#F7F9FB' }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Wholesale manager</p>
          <h1 className="text-2xl font-semibold text-[#1F2937] flex items-center gap-2">
            <Shield className="w-6 h-6 text-[#31C48D]" />
            POS God-view
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            Full stats, live inventory, and archived cashier ledgers cashiers cannot see after midnight.
          </p>
        </div>
        <input
          type="date"
          className="rounded-md border px-3 py-2 text-sm"
          value={viewDate}
          onChange={(e) => setViewDate(e.target.value)}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link to="/inventory/live"><Boxes className="w-4 h-4 mr-1" />Live inventory</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link to="/invoices"><FileText className="w-4 h-4 mr-1" />Invoices</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link to="/pos/cashier">Cashier command</Link>
        </Button>
        <Button variant="outline" size="sm" asChild>
          <Link to="/finance/ssp-clearance">SSP clearance</Link>
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Spinner size="md" /></div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Gross sales</p>
              <p className="text-xl font-bold mt-1">{formatCurrency(stats?.gross_sales_usd ?? 0, 'USD')}</p>
            </div>
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Net cash</p>
              <p className="text-xl font-bold mt-1 text-[#31C48D]">{formatCurrency(stats?.net_cash_usd ?? 0, 'USD')}</p>
            </div>
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Awaiting cash</p>
              <p className="text-xl font-bold mt-1 text-[#F06292]">{stats?.awaiting_cash ?? 0}</p>
            </div>
            <div className={erpCardCls + ' text-left'}>
              <p className={erpMetricLabelCls}>Paid & released</p>
              <p className="text-xl font-bold mt-1">{stats?.paid_released ?? 0}</p>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border bg-white p-4" style={{ borderColor: '#E0E3E6' }}>
              <p className="text-sm font-semibold flex items-center gap-2 mb-3">
                <BarChart3 className="w-4 h-4" />
                Locked rate (org)
              </p>
              <p className="font-mono text-lg">
                {data?.currency_guard?.locked_rate
                  ? `${Number(data.currency_guard.locked_rate).toLocaleString()} SSP/USD`
                  : 'Not locked'}
              </p>
            </div>

            <div
              className="rounded-xl border bg-white p-4 border-l-4 border-l-[#F06292]"
              style={{ borderColor: '#E0E3E6' }}
            >
              <p className={erpMetricLabelCls}>Unrealized forex risk</p>
              <p className="text-xs text-[#6B7280] mt-1 mb-3">
                SSP in drawer vs today&apos;s lock — stress if market rate moves +5%.
              </p>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-[#6B7280] text-xs">SSP in drawer</p>
                  <p className="font-semibold tabular-nums">
                    {formatCurrency(data?.forex_risk?.ssp_in_drawer ?? 0, 'SSP')}
                  </p>
                </div>
                <div>
                  <p className="text-[#6B7280] text-xs">USD anchor (booked)</p>
                  <p className="font-semibold tabular-nums">
                    {formatCurrency(data?.forex_risk?.usd_anchor_in_drawer ?? 0, 'USD')}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[#6B7280] text-xs flex items-center gap-1">
                    <TrendingDown className="w-3.5 h-3.5 text-[#F06292]" />
                    Potential loss @ 5% rate move
                  </p>
                  <p className="text-xl font-bold text-[#F06292] tabular-nums">
                    {formatCurrency(data?.forex_risk?.unrealized_forex_risk_5pct ?? 0, 'USD')}
                  </p>
                  <p className="text-xs text-[#6B7280] mt-1">
                    At locked rate:{' '}
                    {formatCurrency(data?.forex_risk?.usd_value_at_locked_rate ?? 0, 'USD')} functional value
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#E0E3E6' }}>
            <div className="px-4 py-3 border-b font-semibold text-sm flex items-center gap-2">
              <History className="w-4 h-4" />
              Archived cashier registers (historical)
            </div>
            {!data?.archived_registers?.length ? (
              <p className="text-sm text-[#6B7280] p-6">No archived sessions yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-[#6B7280] text-xs">
                    <th className="px-4 py-2">Date</th>
                    <th className="px-4 py-2">Cashier</th>
                    <th className="px-4 py-2 text-right">Gross USD</th>
                    <th className="px-4 py-2 text-right">Net cash USD</th>
                  </tr>
                </thead>
                <tbody>
                  {data.archived_registers.map((r) => (
                    <tr key={`${r.business_date}-${r.cashier_name}`} className="border-b border-[#F7F9FB]">
                      <td className="px-4 py-2">{r.business_date}</td>
                      <td className="px-4 py-2">{r.cashier_name ?? '—'}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatCurrency(r.gross_sales_usd, 'USD')}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatCurrency(r.net_cash_usd, 'USD')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
