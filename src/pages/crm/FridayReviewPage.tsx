import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import {
  CoverageExecutiveStrip,
  TerritoryCoverageHeatExecutive,
} from '@/modules/hife/reporting/TerritoryExecutivePanels'
import { compileRollingSevenDayMetrics } from '@/modules/hife/reporting/compileWeeklyMetrics'
import { addCalendarDaysISO } from '@/modules/hife/reporting/jubaWeek'
import { jubaTodayISO } from '@/modules/hife/dailyFlow/jubaDate'
import type { Database } from '@/types/database'
import type { Json } from '@/types/database'

type WeeklyRow = Database['public']['Tables']['weekly_reports']['Row']

function FridayReviewWorkspace({
  periodEnd,
  uid,
  serverRow,
}: {
  periodEnd: string
  uid: string
  serverRow: WeeklyRow | null
}) {
  const qc = useQueryClient()
  const [wins, setWins] = useState(() => serverRow?.wins ?? '')
  const [challenges, setChallenges] = useState(() => serverRow?.challenges ?? '')
  const [plan, setPlan] = useState(() => serverRow?.next_week_plan ?? '')
  const [status, setStatus] = useState<'draft' | 'submitted'>(() =>
    serverRow?.status === 'submitted' ? 'submitted' : 'draft',
  )

  const metricsQ = useQuery({
    queryKey: ['weekly_compile_metrics_rolling', uid, periodEnd],
    queryFn: async () => compileRollingSevenDayMetrics(supabase, uid, periodEnd),
  })

  const saveMutation = useMutation({
    mutationFn: async (nextStatus: 'draft' | 'submitted') => {
      const compiled = metricsQ.data
      if (!compiled) throw new Error('Analytics are still compiling.')

      if (nextStatus === 'submitted') {
        if (wins.trim().length < 24) throw new Error('Wins field needs depth (24+ characters).')
        if (challenges.trim().length < 24) throw new Error('Challenges field needs depth (24+ characters).')
        if (plan.trim().length < 24) throw new Error('Next week plan needs depth (24+ characters).')
      }

      const payload = {
        profile_id: uid,
        period_end_date: periodEnd,
        status: nextStatus,
        compiled_snapshot: compiled as unknown as Json,
        wins: wins.trim(),
        challenges: challenges.trim(),
        next_week_plan: plan.trim(),
        submitted_at: nextStatus === 'submitted' ? new Date().toISOString() : null,
      }

      const { error } = await supabase.from('weekly_reports').upsert(payload, {
        onConflict: 'profile_id,period_end_date',
      })
      if (error) throw error
    },
    onSuccess: (_, nextStatus) => {
      qc.invalidateQueries({ queryKey: ['weekly_reports', uid, periodEnd] })
      toast.success(nextStatus === 'submitted' ? 'Friday review submitted.' : 'Draft saved.')
      setStatus(nextStatus === 'submitted' ? 'submitted' : 'draft')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const compiled = metricsQ.data
  const periodStart = compiled?.period_start ?? addCalendarDaysISO(periodEnd, -6)

  return (
    <>
      <div className="rounded-xl border border-primary/15 bg-primary/5 px-4 py-3 mb-2 dark:bg-gradient-to-r dark:from-black/40 dark:via-zinc-900/40 dark:to-black/40">
        <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-primary dark:text-cyan-200/90">Live analytics · rolling 7-day window</p>
        <p className="mt-1 text-sm text-foreground tabular-nums dark:text-zinc-200">
          <span className="text-muted-foreground">From</span> {periodStart}{' '}
          <span className="text-muted-foreground">through</span> {periodEnd}{' '}
          <span className="text-muted-foreground">·</span> Africa/Juba
        </p>
      </div>

      {compiled ? (
        <>
          <CoverageExecutiveStrip
            coverage_pct={compiled.coverage_pct}
            pharmacy_visits={compiled.pharmacy_visits}
            doctor_visits={compiled.doctor_visits}
            stock_issue_count={compiled.stock_issue_count}
            expiry_alert_count={compiled.expiry_alert_count}
          />
          <TerritoryCoverageHeatExecutive territory_band={compiled.territory_band} />
        </>
      ) : metricsQ.isLoading ? (
        <p className="text-sm text-muted-foreground">Compiling telemetry…</p>
      ) : (
        <p className="text-sm text-destructive">{metricsQ.error instanceof Error ? metricsQ.error.message : 'Unable to compile metrics.'}</p>
      )}

      <div className="flex flex-wrap justify-end gap-2 text-[11px] uppercase tracking-widest">
        {status === 'submitted' ? (
          <span className="text-emerald-600 dark:text-emerald-400/90">Submitted</span>
        ) : (
          <span className="text-amber-600 dark:text-amber-200/80">Draft</span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-border bg-card p-4 shadow-sm dark:border-white/[0.06] dark:bg-black/20 dark:backdrop-blur-sm">
          <Label className="text-muted-foreground text-xs uppercase tracking-widest">Wins</Label>
          <Textarea
            value={wins}
            disabled={status === 'submitted'}
            onChange={(e) => setWins(e.target.value)}
            rows={6}
            placeholder="Commercial wins, shelf gains, prescriber commitments…"
            className="min-h-[140px] dark:bg-zinc-950/60 dark:border-white/10 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          />
        </div>
        <div className="space-y-2 rounded-xl border border-border bg-card p-4 shadow-sm dark:border-white/[0.06] dark:bg-black/20 dark:backdrop-blur-sm">
          <Label className="text-muted-foreground text-xs uppercase tracking-widest">Challenges</Label>
          <Textarea
            value={challenges}
            disabled={status === 'submitted'}
            onChange={(e) => setChallenges(e.target.value)}
            rows={6}
            placeholder="OOS patterns, competitive pressure, access friction…"
            className="min-h-[140px] dark:bg-zinc-950/60 dark:border-white/10 dark:text-zinc-100 dark:placeholder:text-zinc-600"
          />
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-border bg-card p-4 shadow-sm dark:border-white/[0.06] dark:bg-black/20 dark:backdrop-blur-sm">
        <Label className="text-muted-foreground text-xs uppercase tracking-widest">Next week plan</Label>
        <Textarea
          value={plan}
          disabled={status === 'submitted'}
          onChange={(e) => setPlan(e.target.value)}
          rows={5}
          className="dark:bg-zinc-950/60 dark:border-white/10 dark:text-zinc-100"
          placeholder="Route design, accounts to unlock, sampling, manager support…"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={status === 'submitted' || saveMutation.isPending || !compiled}
          onClick={() => saveMutation.mutate('draft')}
        >
          Save draft
        </Button>
        <Button
          type="button"
          disabled={status === 'submitted' || saveMutation.isPending || !compiled}
          onClick={() => saveMutation.mutate('submitted')}
        >
          Submit Friday review
        </Button>
      </div>
    </>
  )
}

export default function FridayReviewPage() {
  const { user } = useAuth()
  const uid = user?.id
  const [periodEnd, setPeriodEnd] = useState(() => jubaTodayISO())

  const reviewQ = useQuery({
    queryKey: ['weekly_reports', uid, periodEnd],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('weekly_reports')
        .select('*')
        .eq('profile_id', uid!)
        .eq('period_end_date', periodEnd)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const row = reviewQ.data ?? null
  const workspaceKey = `${periodEnd}-${row?.id ?? 'new'}-${row?.updated_at ?? '0'}`

  const shiftWindow = (weeksDelta: number) => {
    setPeriodEnd((d) => addCalendarDaysISO(d, weeksDelta * 7))
  }

  const periodStart = addCalendarDaysISO(periodEnd, -6)

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="HIFE engine · Weekly operating review"
          title="Friday review"
          subtitle="Auto-compiled coverage, stock-out signals, and expiry risk for the trailing seven days. Narrative captures close the loop for leadership — calibrated to Africa/Juba field cadence."
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="icon" onClick={() => shiftWindow(-1)}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="text-xs sm:text-sm tabular-nums text-muted-foreground min-w-[220px] text-center">
                Window ends <span className="text-foreground font-medium">{periodEnd}</span>
              </div>
              <Button type="button" variant="outline" size="icon" onClick={() => shiftWindow(1)}>
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button type="button" variant="ghost" className="text-primary text-xs" onClick={() => setPeriodEnd(jubaTodayISO())}>
                Ending today
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              <span>{periodStart}</span> → <span>{periodEnd}</span>
            </p>
          </div>

          {!uid ? (
            <p className="text-sm text-muted-foreground">Sign in to load your weekly report.</p>
          ) : (
            <FridayReviewWorkspace key={workspaceKey} periodEnd={periodEnd} uid={uid} serverRow={row} />
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
