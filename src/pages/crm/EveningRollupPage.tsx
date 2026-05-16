import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, Moon } from 'lucide-react'
import { toast } from 'sonner'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import FieldDayOdometerGate from '@/modules/governance/FieldDayOdometerGate'
import { supabase } from '../../lib/supabase'
import { cn, getErrorMessage } from '@/lib/utils'
import { useAuth } from '../../hooks/useAuth'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import RepManagerFollowUpQuickForm from '@/modules/hife/manager/RepManagerFollowUpQuickForm'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import type { Json } from '../../types/database'
import { CRM_FIELD_DAY_TZ, formatDateInTimeZone, jubaTodayISO } from '../../modules/hife/dailyFlow/jubaDate'
import { aggregateEveningRollup } from '../../modules/hife/dailyFlow/buildEveningRollup'

function submittedOnJubaDay(ts: string, dayISO: string): boolean {
  return formatDateInTimeZone(ts, CRM_FIELD_DAY_TZ) === dayISO
}

export default function EveningRollupPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const uid = profile?.id
  const today = jubaTodayISO()

  const planQ = useQuery({
    queryKey: ['crm_daily_field_plan', uid, today],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_daily_field_plan')
        .select('goal_calls')
        .eq('profile_id', uid!)
        .eq('plan_date', today)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const visitsQ = useQuery({
    queryKey: ['evening_rollup_visits', uid, today],
    enabled: !!uid,
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - 3)
      const [pharm, doc] = await Promise.all([
        supabase
          .from('crm_pharmacy_smart_visits')
          .select('id, submitted_at, summary_snapshot')
          .eq('profile_id', uid!)
          .gte('submitted_at', since.toISOString())
          .order('submitted_at', { ascending: false }),
        supabase
          .from('crm_doctor_smart_visits')
          .select('id, submitted_at')
          .eq('profile_id', uid!)
          .gte('submitted_at', since.toISOString())
          .order('submitted_at', { ascending: false }),
      ])
      if (pharm.error) throw pharm.error
      if (doc.error) throw doc.error
      const pharmacyRows = (pharm.data ?? []).filter((r) => submittedOnJubaDay(r.submitted_at, today))
      const doctorRows = (doc.data ?? []).filter((r) => submittedOnJubaDay(r.submitted_at, today))
      return { pharmacyRows, doctorRows }
    },
  })

  const rollupQ = useQuery({
    queryKey: ['crm_daily_evening_rollups', uid, today],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_daily_evening_rollups')
        .select('*')
        .eq('profile_id', uid!)
        .eq('rollup_date', today)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const agg = useMemo(() => {
    if (!visitsQ.data) return null
    return aggregateEveningRollup({
      jubaDay: today,
      pharmacyRows: visitsQ.data.pharmacyRows,
      doctorRows: visitsQ.data.doctorRows,
      goalCalls: planQ.data?.goal_calls ?? 10,
    })
  }, [visitsQ.data, today, planQ.data?.goal_calls])

  const submit = useMutation({
    mutationFn: async () => {
      if (!uid || !agg || !visitsQ.data) throw new Error('Nothing to submit.')

      const aggregated_snapshot = {
        pharmacy_visits: agg.pharmacy_visits,
        doctor_visits: agg.doctor_visits,
        calls_made: agg.calls_made,
        orders_placed: agg.orders_placed,
        stock_issue_count: agg.stock_issue_count,
        expiry_risk_count: agg.expiry_risk_count,
        coverage_pct_estimate: agg.coverage_pct_estimate,
        followups_scheduled: agg.followups_scheduled,
        competitor_notes_count: agg.competitor_notes.length,
        stock_issues: agg.stock_issues,
        expiry_risk_labels: agg.expiry_risk_labels,
        competitor_notes: agg.competitor_notes,
      } satisfies Record<string, unknown>

      const pharmacy_visit_ids = visitsQ.data.pharmacyRows.map((r) => r.id)
      const doctor_visit_ids = visitsQ.data.doctorRows.map((r) => r.id)

      const { error } = await supabase.from('crm_daily_evening_rollups').upsert(
        {
          profile_id: uid,
          rollup_date: today,
          aggregated_snapshot: aggregated_snapshot as Json,
          pharmacy_visit_ids,
          doctor_visit_ids,
        },
        { onConflict: 'profile_id,rollup_date' },
      )
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Evening rollup submitted — manager scores refreshed.')
      void qc.invalidateQueries({ queryKey: ['crm_daily_evening_rollups'] })
      void qc.invalidateQueries({ queryKey: ['commercial_exec_pulse'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  return (
    <HifeCrmGate>
      <FieldDayOdometerGate>
      <div className="mx-auto max-w-3xl space-y-6">
        <div
          className={cn(
            'relative overflow-hidden rounded-3xl border border-white/10',
            'bg-gradient-to-br from-slate-950 via-indigo-950 to-zinc-950 text-white',
            'shadow-[0_0_80px_-24px_rgba(129,140,248,0.55)]',
          )}
        >
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.08),transparent_55%)] pointer-events-none" />
          <div className="relative p-6 sm:p-8 space-y-6">
            <Link to="/crm" className="inline-flex items-center gap-1 text-xs font-medium text-white/65 hover:text-white">
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
              CRM home
            </Link>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-indigo-300/90">
                  Evening reporting
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
                  <Moon className="w-8 h-8 text-indigo-300 shrink-0" aria-hidden />
                  Daily rollup
                </h1>
                <p className="mt-2 text-sm text-white/75 max-w-xl leading-relaxed">
                  Auto-built from pharmacy and doctor smart visits submitted on{' '}
                  <strong className="text-white">{today}</strong> ({CRM_FIELD_DAY_TZ.replace('_', ' ')}). Submitting syncs
                  manager-visible territory health and rep performance scores.
                </p>
              </div>
            </div>

            {visitsQ.isLoading || planQ.isLoading ? (
              <div className="flex justify-center py-16">
                <Spinner size="md" />
              </div>
            ) : visitsQ.error ? (
              <p className="text-sm text-rose-300">{getErrorMessage(visitsQ.error)}</p>
            ) : agg ? (
              <div className="rounded-2xl border border-white/12 bg-black/30 p-5 backdrop-blur-md space-y-4 text-sm">
                <div className="grid sm:grid-cols-2 gap-3">
                  <Metric label="Calls made (smart visits)" value={String(agg.calls_made)} />
                  <Metric label="Coverage vs morning goal" value={`${agg.coverage_pct_estimate ?? '—'}%`} />
                  <Metric label="Pharmacy visits" value={String(agg.pharmacy_visits)} />
                  <Metric label="Doctor visits" value={String(agg.doctor_visits)} />
                  <Metric label="Orders placed (pharmacy)" value={String(agg.orders_placed)} />
                  <Metric label="Follow-ups scheduled" value={String(agg.followups_scheduled)} />
                  <Metric label="Stock issue SKUs" value={String(agg.stock_issue_count)} />
                  <Metric label="Expiry risk rows" value={String(agg.expiry_risk_count)} />
                </div>

                {agg.stock_issues.length ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-white/55 mb-1">Stock issues</p>
                    <ul className="list-disc pl-4 text-xs text-white/75 space-y-0.5">
                      {agg.stock_issues.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {agg.expiry_risk_labels.length ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-white/55 mb-1">Expiry risks</p>
                    <ul className="list-disc pl-4 text-xs text-white/75 space-y-0.5">
                      {agg.expiry_risk_labels.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {agg.competitor_notes.length ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-white/55 mb-1">
                      Competitor notes
                    </p>
                    <ul className="list-disc pl-4 text-xs text-white/75 space-y-0.5">
                      {agg.competitor_notes.map((s, idx) => (
                        <li key={`${idx}-${s.slice(0, 24)}`}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    type="button"
                    disabled={submit.isPending}
                    className="bg-gradient-to-r from-indigo-400 to-violet-500 text-black font-semibold border-0"
                    onClick={() => submit.mutate()}
                  >
                    {submit.isPending ? 'Submitting…' : 'Submit evening rollup'}
                  </Button>
                  {rollupQ.data?.submitted_at ? (
                    <p className="text-[11px] text-emerald-300 self-center">
                      Last submitted {new Date(rollupQ.data.submitted_at).toLocaleString()}
                    </p>
                  ) : (
                    <p className="text-[11px] text-white/55 self-center">
                      Managers see scores after first submission today.
                    </p>
                  )}
                </div>
                {agg.calls_made < 1 ? (
                  <p className="text-[11px] text-amber-200">
                    Zero logged visits today — you can still submit; scores reflect idle-field penalties until volume returns.
                  </p>
                ) : null}
              </div>
            ) : null}

            {(effectiveRole === 'sales_representative' || effectiveRole === 'marketing_representative') && (
              <RepManagerFollowUpQuickForm />
            )}
          </div>
        </div>
      </div>
      </FieldDayOdometerGate>
    </HifeCrmGate>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
      <p className="text-[10px] uppercase tracking-wide text-white/45">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
    </div>
  )
}
