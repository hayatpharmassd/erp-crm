import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { todayISO, formatUSD, formatSSP } from '../../lib/utils'
import ServiceWarningStrip from '@/modules/governance/ServiceWarningStrip'
import ManagerRosterServiceWarningStrip from '@/modules/governance/ManagerRosterServiceWarningStrip'

interface ForexRate {
  effective_date: string
  rate: number
  id: string
}

export default function OMDashboard() {
  const { profile } = useAuth()
  const [editingRate, setEditingRate] = useState(false)
  const [newRate, setNewRate]         = useState('')

  const today = todayISO()
  const thirtyDaysAgo = (() => {
    const d = new Date()
    d.setDate(d.getDate() - 30)
    return d.toISOString().split('T')[0]
  })()

  const weekStart = (() => {
    const d = new Date()
    d.setDate(d.getDate() - d.getDay())
    return d.toISOString().split('T')[0]
  })()

  const { data: forexHistory = [] } = useQuery({
    queryKey: ['om_forex_history', thirtyDaysAgo],
    queryFn: async (): Promise<ForexRate[]> => {
      const { data } = await supabase
        .from('forex_rates')
        .select('id, effective_date, rate')
        .gte('effective_date', thirtyDaysAgo)
        .order('effective_date', { ascending: true })
      return (data ?? []) as ForexRate[]
    },
  })

  const todayRate = forexHistory.find((r) => r.effective_date === today)
  const yesterdayRate = (() => {
    const d = new Date()
    d.setDate(d.getDate() - 1)
    const yISO = d.toISOString().split('T')[0]
    return forexHistory.find((r) => r.effective_date === yISO)
  })()

  const rateChange = todayRate && yesterdayRate ? todayRate.rate - yesterdayRate.rate : null

  const { data: weekCollections } = useQuery({
    queryKey: ['om_week_collections', weekStart, today],
    queryFn: async () => {
      const { data } = await supabase
        .from('daily_collections')
        .select('submitted_usd, submitted_ssp, net_sales_usd')
        .gte('date', weekStart)
        .lte('date', today)
        .is('deleted_at', null)
      if (!data) return { usd: 0, ssp: 0 }
      return {
        usd: data.reduce((s, r) => s + (r.net_sales_usd ?? 0), 0),
        ssp: data.reduce((s, r) => s + (r.submitted_ssp ?? 0), 0),
      }
    },
  })

  const setRateMutation = useMutation({
    mutationFn: async (rate: number) => {
      const { error } = await supabase
        .from('forex_rates')
        .upsert({ effective_date: today, rate, set_by: (await supabase.auth.getUser()).data.user?.id ?? null }, { onConflict: 'effective_date' })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['om_forex_history'] })
      queryClient.invalidateQueries({ queryKey: ['forex', 'today'] })
      setEditingRate(false)
      setNewRate('')
      toast.success("Today's forex rate updated.")
    },
  })

  const chartData = forexHistory.map((r) => ({ date: r.effective_date.slice(5), rate: r.rate }))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Welcome, {profile?.full_name || profile?.email}</p>
      </div>

      {profile?.id ? <ServiceWarningStrip profileId={profile.id} /> : null}
      <ManagerRosterServiceWarningStrip />

      {/* Today's Forex Rate */}
      <div className="rounded-xl border border-primary/30 bg-primary p-6 text-primary-foreground">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-primary-foreground/70">Today's USD → SSP Rate</p>
            <p className="mt-2 text-5xl font-bold tracking-tight">
              {todayRate ? todayRate.rate.toLocaleString() : '—'}
            </p>
            <p className="text-xs text-primary-foreground/70 mt-1">{today}</p>
            {rateChange !== null && (
              <p className={`mt-1 text-sm font-medium ${rateChange > 0 ? 'text-emerald-300' : rateChange < 0 ? 'text-red-300' : 'text-primary-foreground/70'}`}>
                {rateChange > 0 ? '+' : ''}{rateChange.toFixed(2)} vs yesterday
              </p>
            )}
            {!todayRate && <p className="mt-1 text-sm text-amber-300">Rate not set for today</p>}
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { setEditingRate((v) => !v); setNewRate(todayRate ? String(todayRate.rate) : '') }}
          >
            {editingRate ? 'Cancel' : 'Update Rate'}
          </Button>
        </div>

        {editingRate && (
          <div className="mt-4 flex items-center gap-3">
            <Input
              type="number"
              step="1"
              min="1"
              placeholder="Enter rate…"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
              className="w-40 bg-white/20 border-white/30 text-white placeholder:text-white/60 focus-visible:ring-white/50"
            />
            <Button
              variant="secondary"
              onClick={() => { const r = parseFloat(newRate); if (r > 0) setRateMutation.mutate(r) }}
              disabled={setRateMutation.isPending || !parseFloat(newRate)}
            >
              {setRateMutation.isPending ? 'Saving…' : 'Save'}
            </Button>
          </div>
        )}
      </div>

      {/* 30-Day Rate History Chart */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-4 text-sm font-semibold">30-Day Forex Rate History</h2>
        {chartData.length < 2 ? (
          <p className="text-sm text-muted-foreground py-4 text-center">Not enough data to show chart. Set forex rates daily.</p>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={chartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
              <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} domain={['auto', 'auto']} />
              <Tooltip
                contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))' }}
                formatter={(v) => [typeof v === 'number' ? v.toLocaleString() : String(v ?? '—'), 'Rate']}
              />
              <Line type="monotone" dataKey="rate" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* This Week's Collections */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">This Week — USD Collections</p>
          <p className="mt-2 text-2xl font-semibold text-primary">{formatUSD(weekCollections?.usd ?? 0)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">Net sales collected since Monday</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">This Week — SSP Collections</p>
          <p className="mt-2 text-2xl font-semibold text-primary">{formatSSP(weekCollections?.ssp ?? 0)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">SSP submitted since Monday</p>
        </div>
      </div>

      {/* Rate Comparison */}
      {(todayRate || yesterdayRate) && (
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Rate Comparison</h2>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">Yesterday</p>
              <p className="font-mono font-semibold">{yesterdayRate ? yesterdayRate.rate.toLocaleString() : '—'}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Today</p>
              <p className="font-mono font-semibold">{todayRate ? todayRate.rate.toLocaleString() : 'Not set'}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
