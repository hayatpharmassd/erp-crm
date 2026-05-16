import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeftRight, Fuel, TrendingDown, TrendingUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { formatCurrency } from '@/lib/utils'

type DrawerSnapshot = {
  ssp_in_drawer: number
  usd_anchor_in_drawer: number
  weighted_sale_rate: number | null
  locked_rate_today: number | null
  usd_value_at_locked_rate: number
  unrealized_forex_risk_5pct: number
}

export default function SspClearancePage() {
  const qc = useQueryClient()
  const [tab, setTab] = useState<'expense' | 'exchange'>('expense')
  const [sspAmount, setSspAmount] = useState('')
  const [usdReceived, setUsdReceived] = useState('')
  const [description, setDescription] = useState('')

  const { data: snapshot, isLoading } = useQuery({
    queryKey: queryKeys.finance.sspDrawer(),
    queryFn: async (): Promise<DrawerSnapshot> => {
      const { data, error } = await wholesaleDb.rpc('get_ssp_drawer_snapshot')
      if (error) throw error
      return data as DrawerSnapshot
    },
    refetchInterval: 15_000,
  })

  const expenseMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await wholesaleDb.rpc('clear_ssp_drawer_expense', {
        p_amount_ssp: Number(sspAmount),
        p_description: description || 'SSP drawer — business expense',
        p_expense_category: 'Operations',
      })
      if (error) throw error
      return data as { expense_usd: number; sale_rate_used: number }
    },
    onSuccess: (res) => {
      toast.success(`Expense booked — ${formatCurrency(res.expense_usd, 'USD')} USD anchor`)
      setSspAmount('')
      setDescription('')
      void qc.invalidateQueries({ queryKey: queryKeys.finance.sspDrawer() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Clearance failed'),
  })

  const exchangeMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await wholesaleDb.rpc('clear_ssp_drawer_exchange', {
        p_amount_ssp: Number(sspAmount),
        p_usd_received: Number(usdReceived),
        p_notes: description || null,
      })
      if (error) throw error
      return data as {
        forex_gain_loss_usd: number
        usd_at_sale_rate: number
        usd_received: number
        sale_rate_avg: number
        realized_rate: number
      }
    },
    onSuccess: (res) => {
      const gain = res.forex_gain_loss_usd >= 0
      toast.success(
        gain
          ? `Forex gain ${formatCurrency(res.forex_gain_loss_usd, 'USD')}`
          : `Forex loss ${formatCurrency(Math.abs(res.forex_gain_loss_usd), 'USD')}`,
      )
      setSspAmount('')
      setUsdReceived('')
      void qc.invalidateQueries({ queryKey: queryKeys.finance.sspDrawer() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Exchange failed'),
  })

  const previewExpenseUsd =
    snapshot?.weighted_sale_rate && sspAmount
      ? Number(sspAmount) / snapshot.weighted_sale_rate
      : null

  const previewVariance =
    snapshot?.weighted_sale_rate && sspAmount && usdReceived
      ? Number(usdReceived) - Number(sspAmount) / snapshot.weighted_sale_rate
      : null

  return (
    <div className="min-h-full space-y-5" style={{ background: '#F7F9FB' }}>
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Finance</p>
        <h1 className="text-2xl font-semibold text-[#1F2937]">SSP clearance</h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Clear SSP from the drawer using the weighted sale rate — expenses and forex realization post to the variance ledger.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12"><Spinner /></div>
      ) : snapshot ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className={erpCardCls + ' text-left'}>
            <p className={erpMetricLabelCls}>SSP in drawer</p>
            <p className="text-xl font-bold mt-1 tabular-nums">{formatCurrency(snapshot.ssp_in_drawer, 'SSP')}</p>
          </div>
          <div className={erpCardCls + ' text-left'}>
            <p className={erpMetricLabelCls}>USD anchor (immutable)</p>
            <p className="text-xl font-bold mt-1 tabular-nums">{formatCurrency(snapshot.usd_anchor_in_drawer, 'USD')}</p>
          </div>
          <div className={erpCardCls + ' text-left'}>
            <p className={erpMetricLabelCls}>Avg sale rate</p>
            <p className="text-xl font-bold mt-1 font-mono">
              {snapshot.weighted_sale_rate ? snapshot.weighted_sale_rate.toLocaleString() : '—'}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex gap-2">
        <Button variant={tab === 'expense' ? 'default' : 'outline'} size="sm" onClick={() => setTab('expense')}>
          <Fuel className="w-4 h-4 mr-1" /> Path A — Expense
        </Button>
        <Button variant={tab === 'exchange' ? 'default' : 'outline'} size="sm" onClick={() => setTab('exchange')}>
          <ArrowLeftRight className="w-4 h-4 mr-1" /> Path B — Exchange
        </Button>
      </div>

      <div className="rounded-xl border bg-white p-5 max-w-lg space-y-4" style={{ borderColor: '#E0E3E6' }}>
        <div>
          <Label className="text-xs">SSP amount to clear</Label>
          <Input type="number" min={0} className="mt-1 font-mono" value={sspAmount} onChange={(e) => setSspAmount(e.target.value)} />
        </div>
        {tab === 'expense' ? (
          <>
            <div>
              <Label className="text-xs">Description</Label>
              <Input className="mt-1" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Fuel" />
            </div>
            {previewExpenseUsd != null ? (
              <p className="text-sm text-[#6B7280]">
                Expense USD (sale rate): <strong>{formatCurrency(previewExpenseUsd, 'USD')}</strong>
              </p>
            ) : null}
            <Button
              className="w-full"
              disabled={!sspAmount || expenseMutation.isPending}
              onClick={() => expenseMutation.mutate()}
            >
              {expenseMutation.isPending ? <Spinner size="sm" /> : 'Record business expense'}
            </Button>
          </>
        ) : (
          <>
            <div>
              <Label className="text-xs">Actual USD received at bureau</Label>
              <Input type="number" min={0} step="0.01" className="mt-1 font-mono" value={usdReceived} onChange={(e) => setUsdReceived(e.target.value)} />
            </div>
            {previewVariance != null ? (
              <p className={`text-sm flex items-center gap-1 ${previewVariance >= 0 ? 'text-[#31C48D]' : 'text-[#F06292]'}`}>
                {previewVariance >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                Forex variance preview: {formatCurrency(previewVariance, 'USD')}
              </p>
            ) : null}
            <Button
              className="w-full"
              disabled={!sspAmount || !usdReceived || exchangeMutation.isPending}
              onClick={() => exchangeMutation.mutate()}
            >
              {exchangeMutation.isPending ? <Spinner size="sm" /> : 'Post exchange & variance'}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
