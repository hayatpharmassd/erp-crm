import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useAuth } from '../../hooks/useAuth'
import { useCustodyBalance } from './useCustodyBalance'
import { useForexStore } from '../../store/useForexStore'
import { useSSPExchange } from './useSSPExchange'
import ConfirmModal from '../../components/ui/ConfirmModal'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import { formatUSD, formatSSP, formatDate, todayISO } from '../../lib/utils'
import type { SspExchange } from '../../types'

export default function SSPExchangePage() {
  const { user } = useAuth()
  const mutation  = useSSPExchange()
  const forexRate = useForexStore((s) => s.forexRate)
  const { ssp: sspBalance, usd: usdBalance } = useCustodyBalance(user?.id)

  const [sspAmount,   setSSPAmount]   = useState('')
  const [rate,        setRate]        = useState(forexRate ? String(forexRate) : '')
  const [usdReceived, setUSDReceived] = useState('')
  const [bureau,      setBureau]      = useState('')
  const [notes,       setNotes]       = useState('')
  const [date,        setDate]        = useState(todayISO())
  const [error,       setError]       = useState<string | null>(null)
  const [success,     setSuccess]     = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  const ssp = parseFloat(sspAmount) || 0
  const r   = parseFloat(rate) || 0
  const usd = parseFloat(usdReceived) || 0

  function handleSSPChange(v: string) {
    setSSPAmount(v)
    const s = parseFloat(v) || 0
    if (r > 0 && s > 0) setUSDReceived((s / r).toFixed(2))
  }

  function handleRateChange(v: string) {
    setRate(v)
    const newRate = parseFloat(v) || 0
    if (newRate > 0 && ssp > 0) setUSDReceived((ssp / newRate).toFixed(2))
  }

  const profitLoss = forexRate && forexRate > 0 ? usd - (ssp / forexRate) : null

  const { data: history = [], isError: historyError } = useQuery({
    queryKey: queryKeys.sspExchanges.all(),
    queryFn: async (): Promise<SspExchange[]> => {
      const { data, error } = await supabase
        .from('ssp_exchanges')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20)
      if (error) throw error
      return data ?? []
    },
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (ssp <= 0)         { setError('SSP amount must be > 0'); return }
    if (r <= 0)           { setError('Rate must be > 0'); return }
    if (usd <= 0)         { setError('USD received must be > 0'); return }
    if (ssp > sspBalance) { setError(`Insufficient SSP balance (${formatSSP(sspBalance)})`); return }
    setShowConfirm(true)
  }

  async function doExchange() {
    setShowConfirm(false)
    try {
      await mutation.mutateAsync({
        ssp_amount:    ssp,
        exchange_rate: r,
        usd_received:  usd,
        daily_rate:    forexRate ?? null,
        forex_bureau:  bureau.trim() || null,
        notes:         notes.trim() || null,
        date,
        profile_id:    user!.id,
      })
      setSSPAmount(''); setRate(forexRate ? String(forexRate) : '')
      setUSDReceived(''); setBureau(''); setNotes(''); setDate(todayISO())
      setSuccess(true)
      setTimeout(() => setSuccess(false), 3000)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Exchange failed')
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">SSP Exchange</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Exchange SSP cash for USD</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Form */}
        <div className="rounded-xl border border-border bg-card p-5">
          {/* Balances */}
          <div className="mb-4 rounded-lg bg-muted/40 p-3 text-sm flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-muted-foreground">SSP in hand: </span>
              <span className="font-mono tabular-nums font-medium">{formatSSP(sspBalance)}</span>
            </div>
            <div>
              <span className="text-muted-foreground">USD in hand: </span>
              <span className="font-mono tabular-nums font-medium">{formatUSD(usdBalance)}</span>
            </div>
            {forexRate && (
              <div>
                <span className="text-muted-foreground text-xs">Day rate: {forexRate.toLocaleString()}</span>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>SSP Amount</Label>
                <Input type="number" min="0" step="0.01" value={sspAmount}
                  onChange={(e) => handleSSPChange(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label>Exchange Rate</Label>
                <Input type="number" min="0" step="0.01" value={rate}
                  onChange={(e) => handleRateChange(e.target.value)} required />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>USD Received</Label>
              <Input type="number" min="0" step="0.01" value={usdReceived}
                onChange={(e) => setUSDReceived(e.target.value)} required />
              {ssp > 0 && r > 0 && (
                <p className="text-xs text-muted-foreground">At this rate: {formatUSD(ssp / r)}</p>
              )}
            </div>

            {profitLoss !== null && usd > 0 && ssp > 0 && (
              <div className={cn('rounded-lg p-3 text-sm border', profitLoss >= 0
                ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-destructive/5 border-destructive/20 text-destructive'
              )}>
                vs. day rate: {profitLoss >= 0 ? '+' : ''}{formatUSD(profitLoss)}
                {profitLoss >= 0 ? ' — better than day rate' : ' — worse than day rate'}
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>Forex Bureau (optional)</Label>
                <Input type="text" value={bureau} onChange={(e) => setBureau(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Date</Label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes (optional)</Label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              />
            </div>

            {error   && <p className="text-sm text-destructive">{error}</p>}
            {success && <p className="text-sm text-emerald-600">Exchange recorded successfully.</p>}

            <Button type="submit" disabled={mutation.isPending} className="w-full">
              {mutation.isPending ? 'Processing…' : 'Record Exchange'}
            </Button>
          </form>
        </div>

        {/* History */}
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-4 text-sm font-semibold">Exchange History</h2>
          {historyError ? (
            <p className="text-sm text-destructive">Failed to load history.</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">No exchanges recorded.</p>
          ) : (
            <div className="space-y-3">
              {history.map((ex) => (
                <div key={ex.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium">{formatDate(ex.date)}</span>
                    <span className="font-mono tabular-nums">{formatUSD(ex.usd_received)}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground mt-0.5">
                    <span>{formatSSP(ex.ssp_amount)} @ {ex.exchange_rate.toLocaleString()}</span>
                    {ex.profit_loss_usd !== null && (
                      <span className={ex.profit_loss_usd >= 0 ? 'text-emerald-600' : 'text-destructive'}>
                        {ex.profit_loss_usd >= 0 ? '+' : ''}{formatUSD(ex.profit_loss_usd)}
                      </span>
                    )}
                  </div>
                  {ex.forex_bureau && <p className="text-xs text-muted-foreground">{ex.forex_bureau}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showConfirm && (
        <ConfirmModal
          title="Record SSP Exchange"
          confirmLabel="Record Exchange"
          isPending={mutation.isPending}
          onConfirm={doExchange}
          onCancel={() => setShowConfirm(false)}
        >
          <div className="rounded-lg bg-muted/50 p-3 space-y-1 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">SSP Out:</span><span className="font-mono tabular-nums">{formatSSP(ssp)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Exchange Rate:</span><span className="font-mono tabular-nums">{r.toLocaleString()}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">USD Received:</span><span className="font-mono tabular-nums">{formatUSD(usd)}</span></div>
            {profitLoss !== null && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">vs. Day Rate:</span>
                <span className={cn('font-mono tabular-nums', profitLoss >= 0 ? 'text-emerald-600' : 'text-destructive')}>
                  {profitLoss >= 0 ? '+' : ''}{formatUSD(profitLoss)}
                </span>
              </div>
            )}
          </div>
        </ConfirmModal>
      )}
    </div>
  )
}
