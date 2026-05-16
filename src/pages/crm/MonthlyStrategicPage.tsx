import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { compileMonthlyExecutivePulse } from '@/modules/hife/reporting/compileMonthlyPulse'
import { jubaMonthFirstISO, parseKeyAccounts, type KeyAccountRow } from '@/modules/hife/reporting/monthlyStrategicHelpers'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { Json } from '@/types/database'
import type { Database } from '@/types/database'

type MonthlyRow = Database['public']['Tables']['crm_monthly_strategic_reports']['Row']

function MonthlyWorkspace({
  monthFirst,
  uid,
  serverRow,
}: {
  monthFirst: string
  uid: string
  serverRow: MonthlyRow | null
}) {
  const qc = useQueryClient()
  const [insights, setInsights] = useState(() => serverRow?.market_share_insights ?? '')
  const [recommendations, setRecommendations] = useState(() => serverRow?.strategic_recommendations ?? '')
  const [salesActual, setSalesActual] = useState(() =>
    serverRow?.sales_actual != null ? String(serverRow.sales_actual) : '',
  )
  const [salesTarget, setSalesTarget] = useState(() =>
    serverRow?.sales_target != null ? String(serverRow.sales_target) : '',
  )
  const [accounts, setAccounts] = useState<KeyAccountRow[]>(() => parseKeyAccounts(serverRow?.key_accounts_performance ?? null))
  const [status, setStatus] = useState<'draft' | 'submitted'>(() =>
    serverRow?.status === 'submitted' ? 'submitted' : 'draft',
  )

  const appliedOrgTargetRef = useRef(false)

  const orgTargetQ = useQuery({
    queryKey: ['crm_monthly_targets_prefill', uid, monthFirst],
    enabled: !!uid && serverRow?.sales_target == null,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_monthly_targets')
        .select('target_amount')
        .eq('profile_id', uid)
        .eq('target_month', monthFirst)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  useEffect(() => {
    if (serverRow?.sales_target != null) return
    if (appliedOrgTargetRef.current) return
    const row = orgTargetQ.data
    if (!row || row.target_amount == null) return
    appliedOrgTargetRef.current = true
    setSalesTarget(String(row.target_amount))
  }, [orgTargetQ.data, serverRow?.sales_target])

  const pulseQ = useQuery({
    queryKey: ['crm_monthly_executive_pulse', uid, monthFirst, salesActual, salesTarget],
    enabled: !!uid,
    queryFn: async () => {
      const sa = salesActual.trim() === '' ? null : Number(salesActual)
      const st = salesTarget.trim() === '' ? null : Number(salesTarget)
      return compileMonthlyExecutivePulse(
        supabase,
        uid,
        monthFirst,
        sa != null && Number.isFinite(sa) ? sa : null,
        st != null && Number.isFinite(st) ? st : null,
      )
    },
  })

  const saveMutation = useMutation({
    mutationFn: async (nextStatus: 'draft' | 'submitted') => {
      const actualN = salesActual.trim() === '' ? null : Number(salesActual)
      const targetN = salesTarget.trim() === '' ? null : Number(salesTarget)
      const actualClean = actualN != null && Number.isFinite(actualN) ? actualN : null
      const targetClean = targetN != null && Number.isFinite(targetN) ? targetN : null

      const pulse =
        pulseQ.data ??
        (await compileMonthlyExecutivePulse(supabase, uid, monthFirst, actualClean, targetClean))

      const ka = accounts
        .map((a) => ({
          account_name: a.account_name.trim(),
          vs_target_pct: a.vs_target_pct,
          performance_note: a.performance_note.trim(),
        }))
        .filter((a) => a.account_name.length > 0)

      if (nextStatus === 'submitted') {
        if (insights.trim().length < 20) throw new Error('Market share movement needs depth (20+ chars).')
        if (recommendations.trim().length < 20) throw new Error('Strategic recommendations need depth (20+ chars).')
        if (actualClean == null || targetClean == null || targetClean <= 0) throw new Error('Sales actual & positive target required.')
        if (ka.length < 1) throw new Error('Add at least one key account row.')
      }

      const payload = {
        profile_id: uid,
        report_month: monthFirst,
        status: nextStatus,
        market_share_insights: insights.trim(),
        strategic_recommendations: recommendations.trim(),
        sales_actual: actualClean,
        sales_target: targetClean,
        key_accounts_performance: ka as unknown as Json,
        compiled_pulse: pulse as unknown as Json,
        submitted_at: nextStatus === 'submitted' ? new Date().toISOString() : null,
      }

      const { error } = await supabase.from('crm_monthly_strategic_reports').upsert(payload, {
        onConflict: 'profile_id,report_month',
      })
      if (error) throw error
    },
    onSuccess: (_, nextStatus) => {
      qc.invalidateQueries({ queryKey: ['crm_monthly_strategic_reports_mine', uid, monthFirst] })
      qc.invalidateQueries({ queryKey: ['crm_monthly_strategic_board', monthFirst] })
      toast.success(nextStatus === 'submitted' ? 'Monthly brief submitted.' : 'Draft saved.')
      setStatus(nextStatus === 'submitted' ? 'submitted' : 'draft')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <>
      {pulseQ.data ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <div className="rounded-xl border border-primary/15 bg-primary/5 px-4 py-3 shadow-sm dark:border-white/[0.08] dark:bg-gradient-to-br dark:from-cyan-950/40 dark:to-black/40 dark:shadow-inner dark:shadow-black/50">
              <p className="text-[10px] uppercase tracking-widest text-primary dark:text-cyan-300/85">Sales attainment</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground dark:text-white">
                {pulseQ.data.sales_attainment_pct != null ? `${pulseQ.data.sales_attainment_pct}%` : '—'}
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">Actual ÷ target from template</p>
            </div>
            <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm dark:border-white/[0.08] dark:bg-black/35 dark:shadow-inner dark:shadow-black/50">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Rollup coverage</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-foreground dark:text-white">{pulseQ.data.rollup_days}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">Evening rollup days logged</p>
            </div>
            <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm dark:border-white/[0.08] dark:bg-black/35 dark:shadow-inner dark:shadow-black/50">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Orders captured</p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-300">{pulseQ.data.orders_placed_sum}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">Via rollup snapshots</p>
            </div>
            <div className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm dark:border-white/[0.08] dark:bg-black/35 dark:shadow-inner dark:shadow-black/50">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Field throughput</p>
              <p className="mt-2 text-xl font-semibold tabular-nums text-foreground dark:text-white">
                {pulseQ.data.pharmacy_visits_sum}/{pulseQ.data.doctor_visits_sum}
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground">Pharmacy / doctor touches</p>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/20 bg-emerald-50/70 px-4 py-4 mb-6 dark:bg-gradient-to-r dark:from-emerald-950/25 dark:via-black/30 dark:to-transparent">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-700 dark:text-emerald-300/90 mb-3">
              Territory growth · vs prior calendar month
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Distinct facilities</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-foreground dark:text-white">
                  {pulseQ.data.territory_growth.unique_facilities_current}
                  <span className="text-sm font-normal text-muted-foreground">
                    {' '}
                    (
                    {pulseQ.data.territory_growth.unique_facilities_current -
                      pulseQ.data.territory_growth.unique_facilities_prior >= 0
                      ? '+'
                      : ''}
                    {pulseQ.data.territory_growth.unique_facilities_current -
                      pulseQ.data.territory_growth.unique_facilities_prior}
                    )
                  </span>
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Prior month sites</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-foreground dark:text-zinc-300">
                  {pulseQ.data.territory_growth.unique_facilities_prior}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Pharmacy visits Δ</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-sky-700 dark:text-cyan-200">
                  {pulseQ.data.territory_growth.pharmacy_visits_current - pulseQ.data.territory_growth.pharmacy_visits_prior >= 0
                    ? '+'
                    : ''}
                  {pulseQ.data.territory_growth.pharmacy_visits_current -
                    pulseQ.data.territory_growth.pharmacy_visits_prior}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Doctor visits Δ</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-indigo-700 dark:text-indigo-200">
                  {pulseQ.data.territory_growth.doctor_visits_current - pulseQ.data.territory_growth.doctor_visits_prior >= 0
                    ? '+'
                    : ''}
                  {pulseQ.data.territory_growth.doctor_visits_current - pulseQ.data.territory_growth.doctor_visits_prior}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[10px] text-muted-foreground">
              Benchmark window · prior {pulseQ.data.territory_growth.prior_month_start.slice(0, 7)} → current{' '}
              {pulseQ.data.month_start.slice(0, 7)}
            </p>
          </div>
        </>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2">
          <Label className="text-muted-foreground text-xs uppercase tracking-widest">Sales actual</Label>
          <Input
            type="number"
            value={salesActual}
            disabled={status === 'submitted'}
            onChange={(e) => setSalesActual(e.target.value)}
            className="dark:bg-black/35 dark:border-white/10 dark:text-white"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground text-xs uppercase tracking-widest">Sales target</Label>
          <Input
            type="number"
            value={salesTarget}
            disabled={status === 'submitted'}
            onChange={(e) => setSalesTarget(e.target.value)}
            className="dark:bg-black/35 dark:border-white/10 dark:text-white"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-muted-foreground text-xs uppercase tracking-widest">Market share movement</Label>
        <Textarea
          rows={5}
          value={insights}
          disabled={status === 'submitted'}
          onChange={(e) => setInsights(e.target.value)}
          className="dark:bg-black/35 dark:border-white/10 dark:text-zinc-100"
          placeholder="Share-of-voice shifts, wholesale leakage, wins/losses vs incumbent brands…"
        />
      </div>
      <div className="space-y-2">
        <Label className="text-muted-foreground text-xs uppercase tracking-widest">Strategic recommendations</Label>
        <Textarea
          rows={5}
          value={recommendations}
          disabled={status === 'submitted'}
          onChange={(e) => setRecommendations(e.target.value)}
          className="dark:bg-black/35 dark:border-white/10 dark:text-zinc-100"
          placeholder="Where to double-down, accounts to elevate, experiments for next cycle…"
        />
      </div>

      <div className="space-y-3 border-t border-border pt-5 dark:border-white/[0.07]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Key account performance</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={status === 'submitted'}
            onClick={() =>
              setAccounts((a) => [...a, { account_name: '', vs_target_pct: null, performance_note: '' }])
            }
          >
            Add row
          </Button>
        </div>
        <div className="space-y-3">
          {accounts.map((row, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-border bg-muted/30 p-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)_auto] dark:border-white/[0.07] dark:bg-black/25"
            >
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">Account</Label>
                <Input
                  value={row.account_name}
                  disabled={status === 'submitted'}
                  onChange={(e) => {
                    const next = [...accounts]
                    next[idx] = { ...row, account_name: e.target.value }
                    setAccounts(next)
                  }}
                  className="dark:bg-black/35 dark:border-white/10 dark:text-white"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] text-muted-foreground">vs Target %</Label>
                <Input
                  type="number"
                  value={row.vs_target_pct ?? ''}
                  disabled={status === 'submitted'}
                  onChange={(e) => {
                    const next = [...accounts]
                    const raw = e.target.value
                    next[idx] = {
                      ...row,
                      vs_target_pct: raw === '' ? null : Number(raw),
                    }
                    setAccounts(next)
                  }}
                  className="dark:bg-black/35 dark:border-white/10 dark:text-white"
                />
              </div>
              <div className="space-y-1 md:col-span-1">
                <Label className="text-[10px] text-muted-foreground">Performance note</Label>
                <Input
                  value={row.performance_note}
                  disabled={status === 'submitted'}
                  onChange={(e) => {
                    const next = [...accounts]
                    next[idx] = { ...row, performance_note: e.target.value }
                    setAccounts(next)
                  }}
                  className="dark:bg-black/35 dark:border-white/10 dark:text-white"
                />
              </div>
              <div className="flex items-end justify-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={status === 'submitted' || accounts.length <= 1}
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => setAccounts((a) => a.filter((_, i) => i !== idx))}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={status === 'submitted' || saveMutation.isPending} onClick={() => saveMutation.mutate('draft')}>
          Save draft
        </Button>
        <Button type="button" disabled={status === 'submitted' || saveMutation.isPending} onClick={() => saveMutation.mutate('submitted')}>
          Submit monthly brief
        </Button>
        <Button type="button" variant="outline" onClick={() => pulseQ.refetch()}>
          Refresh rollup pulse
        </Button>
      </div>

      {status === 'submitted' ? (
        <p className="text-[11px] text-emerald-600 dark:text-emerald-400/90 uppercase tracking-widest">Submitted · edit locked</p>
      ) : (
        <p className="text-[11px] text-muted-foreground">Draft saves accept incomplete KPIs; submission enforces narrative depth.</p>
      )}
    </>
  )
}

export default function MonthlyStrategicPage() {
  const { user, profile, role, session } = useAuth()
  const uid = user?.id
  const effectiveRole = effectiveAppRole(profile, role, session)

  const managerView =
    effectiveRole === 'admin' ||
    effectiveRole === 'ceo' ||
    effectiveRole === 'wholesale_manager' ||
    effectiveRole === 'operations_manager'

  const [monthFirst, setMonthFirst] = useState(() => jubaMonthFirstISO())

  const monthParts = useMemo(() => {
    const [y, m] = monthFirst.split('-').map(Number)
    return { y, m }
  }, [monthFirst])

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(monthParts.y, monthParts.m - 1 + delta, 1))
    const yy = d.getUTCFullYear()
    const mm = d.getUTCMonth() + 1
    setMonthFirst(`${yy}-${String(mm).padStart(2, '0')}-01`)
  }

  const mineQ = useQuery({
    queryKey: ['crm_monthly_strategic_reports_mine', uid, monthFirst],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_monthly_strategic_reports')
        .select('*')
        .eq('profile_id', uid!)
        .eq('report_month', monthFirst)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const boardQ = useQuery({
    queryKey: ['crm_monthly_strategic_board', monthFirst],
    enabled: managerView,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_monthly_strategic_reports')
        .select(
          `
          id,
          profile_id,
          status,
          sales_actual,
          sales_target,
          market_share_insights,
          strategic_recommendations,
          key_accounts_performance,
          compiled_pulse,
          profiles ( full_name, email, app_role )
        `,
        )
        .eq('report_month', monthFirst)
      if (error) throw error
      const rows = data ?? []
      rows.sort((a, b) => {
        const na = ((a.profiles as { full_name?: string } | null)?.full_name ?? '').toLowerCase()
        const nb = ((b.profiles as { full_name?: string } | null)?.full_name ?? '').toLowerCase()
        return na.localeCompare(nb)
      })
      return rows
    },
  })

  const chartRows = useMemo(() => {
    return (boardQ.data ?? []).map((r) => {
      const name =
        (r.profiles as { full_name?: string; email?: string } | null)?.full_name?.split(' ')[0] ??
        (r.profiles as { email?: string } | null)?.email ??
        'Rep'
      const actual = Number(r.sales_actual) || 0
      const target = Number(r.sales_target) || 0
      return { name: name.slice(0, 14), actual, target }
    })
  }, [boardQ.data])

  const mineRow = mineQ.data ?? null
  const workspaceKey = `${monthFirst}-${mineRow?.id ?? 'new'}-${mineRow?.updated_at ?? '0'}`

  return (
    <HifeCrmGate>
      <div className="space-y-8">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Monthly strategic memo"
          title="Market posture & recommendations"
          subtitle="Blend qualitative insight with quantitative honesty. Pulse tiles summarise evening rollup throughput for the month; managers see consolidated attainment vs targets alongside key-account narratives."
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => shiftMonth(-1)}>
                Prev
              </Button>
              <span className="text-sm text-foreground tabular-nums font-medium">{monthFirst.slice(0, 7)}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => shiftMonth(1)}>
                Next
              </Button>
              <Button type="button" variant="ghost" className="text-primary text-xs" onClick={() => setMonthFirst(jubaMonthFirstISO())}>
                This month
              </Button>
            </div>
          </div>

          {managerView && chartRows.length > 0 ? (
            <div className="h-56 rounded-xl border border-border bg-card px-2 py-3 mb-6 shadow-sm dark:border-white/[0.07] dark:bg-black/35">
              <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground mb-2">
                Sales vs target — field bench (submitted rows)
              </p>
              <div className="h-[calc(100%-1.5rem)] min-h-[180px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartRows} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="name" stroke="hsl(var(--muted-foreground))" tick={{ fill: 'hsl(var(--foreground))', fontSize: 11 }} axisLine={false} />
                    <YAxis stroke="hsl(var(--muted-foreground))" tick={{ fill: 'hsl(var(--foreground))', fontSize: 11 }} axisLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                      formatter={(value: unknown, name: unknown) => [
                        `${Number(value ?? 0)}`,
                        String(name) === 'actual' ? 'Sales actual' : 'Target',
                      ]}
                    />
                    <Bar dataKey="target" fill="hsl(var(--muted-foreground))" radius={[6, 6, 2, 2]} opacity={0.55} name="target" />
                    <Bar dataKey="actual" fill="hsl(var(--primary))" radius={[6, 6, 2, 2]} opacity={0.92} name="actual" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {!uid ? (
            <p className="text-sm text-muted-foreground">Sign in to compose your monthly strategic brief.</p>
          ) : (
            <MonthlyWorkspace key={workspaceKey} monthFirst={monthFirst} uid={uid} serverRow={mineRow} />
          )}
        </ChromeExecutiveShell>

        {managerView ? (
          <ChromeExecutiveShell
            variant="analytics"
            eyebrow="Manager oversight"
            title="Portfolio synthesis"
            subtitle="Executive landing strip for monthly submissions — skim attainment bars above, then validate narratives at depth."
          >
            {!boardQ.data?.length ? (
              <p className="text-sm text-muted-foreground">No submissions for this month yet.</p>
            ) : (
              <div className="rounded-xl border border-border overflow-x-auto dark:border-white/[0.07]">
                <Table>
                  <TableHeader>
                    <TableRow className="dark:border-white/10 hover:bg-transparent">
                      <TableHead>Rep</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead className="text-right">Actual</TableHead>
                      <TableHead className="text-right">Target</TableHead>
                      <TableHead className="text-right">%</TableHead>
                      <TableHead>Key accounts</TableHead>
                      <TableHead>Roll-up pulse</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {boardQ.data.map((row) => {
                      const pr = row.profiles as { full_name?: string; email?: string; app_role?: string } | null
                      const actual = Number(row.sales_actual) || 0
                      const target = Number(row.sales_target) || 0
                      const pct = target > 0 ? Math.round((actual / target) * 100) : null
                      const kas = parseKeyAccounts(row.key_accounts_performance as Json)
                      const pulse = row.compiled_pulse as {
                        orders_placed_sum?: number
                        pharmacy_visits_sum?: number
                        doctor_visits_sum?: number
                        territory_growth?: {
                          unique_facilities_current?: number
                          unique_facilities_prior?: number
                        }
                      } | null
                      return (
                        <TableRow key={row.id} className="dark:border-white/10">
                          <TableCell className="font-medium">{pr?.full_name ?? pr?.email ?? row.profile_id}</TableCell>
                          <TableCell className="text-muted-foreground text-xs">{pr?.app_role?.replace(/_/g, ' ') ?? '—'}</TableCell>
                          <TableCell className="text-right tabular-nums">{actual.toLocaleString()}</TableCell>
                          <TableCell className="text-right tabular-nums">{target.toLocaleString()}</TableCell>
                          <TableCell className="text-right tabular-nums text-emerald-600 dark:text-emerald-300">{pct != null ? `${pct}%` : '—'}</TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-[320px]">
                            <ul className="list-disc pl-4 space-y-1">
                              {kas.slice(0, 4).map((k, i) => (
                                <li key={i}>
                                  <span className="text-foreground">{k.account_name || 'Account'}</span>
                                  {k.vs_target_pct != null ? ` · ${k.vs_target_pct}% vs target` : ''}
                                  {k.performance_note ? ` — ${k.performance_note}` : ''}
                                </li>
                              ))}
                            </ul>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                            Orders {pulse?.orders_placed_sum ?? '—'} · P/D {pulse?.pharmacy_visits_sum ?? '—'}/
                            {pulse?.doctor_visits_sum ?? '—'}
                            {pulse?.territory_growth &&
                            pulse.territory_growth.unique_facilities_current != null &&
                            pulse.territory_growth.unique_facilities_prior != null ? (
                              <span className="block mt-1 text-[10px] text-emerald-600 dark:text-emerald-300/90">
                                Sites {pulse.territory_growth.unique_facilities_current} (
                                {pulse.territory_growth.unique_facilities_current -
                                  pulse.territory_growth.unique_facilities_prior >=
                                0
                                  ? '+'
                                  : ''}
                                {pulse.territory_growth.unique_facilities_current -
                                  pulse.territory_growth.unique_facilities_prior}{' '}
                                vs prior)
                              </span>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </ChromeExecutiveShell>
        ) : null}
      </div>
    </HifeCrmGate>
  )
}
