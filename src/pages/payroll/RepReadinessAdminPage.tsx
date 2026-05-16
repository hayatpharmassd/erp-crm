import { useMemo, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ExternalLink, GraduationCap, MapPin, NotebookPen, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagePayrollStaff } from '@/modules/payroll/payrollStaffAccess'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage, cn } from '@/lib/utils'
import type { Tables } from '@/types/database'

type EmpRow = Pick<
  Tables<'employees'>,
  | 'id'
  | 'full_name'
  | 'profile_id'
  | 'commercial_onboarding_start_date'
  | 'commercial_onboarding_completed_at'
  | 'commercial_onboarding_phase_override'
>

type VaultRow = Pick<
  Tables<'document_vault'>,
  'id' | 'employee_id' | 'document_type' | 'document_url' | 'expiry_date' | 'created_at'
>

const PHASE_LABEL: Record<number, string> = {
  1: 'Phase 1 · Foundation',
  2: 'Phase 2 · Territory execution',
  3: 'Phase 3 · Leadership',
  4: 'Complete',
}

const VAULT_ONBOARDING_LABEL: Record<'territory_map' | 'product_quiz', string> = {
  territory_map: 'Territory map',
  product_quiz: 'Product quiz',
}

export default function RepReadinessAdminPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const allowed = canManagePayrollStaff(effectiveRole)

  const employeesQ = useQuery({
    queryKey: ['employees_rep_readiness_onboarding'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employees')
        .select(
          'id, full_name, profile_id, commercial_onboarding_start_date, commercial_onboarding_completed_at, commercial_onboarding_phase_override',
        )
        .not('commercial_onboarding_start_date', 'is', null)
        .is('commercial_onboarding_completed_at', null)
        .is('deleted_at', null)
        .order('full_name')
      if (error) throw error
      return (data ?? []) as EmpRow[]
    },
  })

  const idsKey = useMemo(() => (employeesQ.data ?? []).map((e) => e.id).join(','), [employeesQ.data])

  const phaseMapQ = useQuery({
    queryKey: ['rep_readiness_phases', idsKey],
    enabled: allowed && !!employeesQ.data?.length,
    queryFn: async () => {
      const m = new Map<string, number | null>()
      for (const e of employeesQ.data ?? []) {
        const { data, error } = await supabase.rpc('commercial_onboarding_phase_for_employee', {
          p_employee_id: e.id,
        })
        if (!error) m.set(e.id, data as number | null)
      }
      return m
    },
  })

  const videoStatsQ = useQuery({
    queryKey: ['rep_readiness_video_stats', idsKey],
    enabled: allowed && !!employeesQ.data?.length,
    queryFn: async () => {
      const empIds = (employeesQ.data ?? []).map((x) => x.id)
      const [{ data: cards, error: e1 }, { data: views, error: e2 }] = await Promise.all([
        supabase.from('crm_product_battlecards').select('id').not('training_video_url', 'is', null),
        supabase.from('employee_video_views').select('employee_id, battlecard_id, completed_at').in('employee_id', empIds),
      ])
      if (e1) throw e1
      if (e2) throw e2
      const total = cards?.length ?? 0
      const perEmp = new Map<string, { completed: number; pct: number | null }>()
      for (const empId of empIds) {
        const done = new Set(
          (views ?? []).filter((v) => v.employee_id === empId && v.completed_at != null).map((v) => v.battlecard_id),
        ).size
        const pct = total === 0 ? null : Math.min(100, Math.round((done / total) * 100))
        perEmp.set(empId, { completed: done, pct })
      }
      return { totalVideos: total, perEmp }
    },
  })

  const vaultQ = useQuery({
    queryKey: ['rep_readiness_vault', idsKey],
    enabled: allowed && !!employeesQ.data?.length,
    queryFn: async () => {
      const ids = (employeesQ.data ?? []).map((e) => e.id)
      const { data, error } = await supabase
        .from('document_vault')
        .select('id, employee_id, document_type, document_url, expiry_date, created_at')
        .in('employee_id', ids)
        .in('document_type', ['territory_map', 'product_quiz'])
        .order('created_at', { ascending: false })
      if (error) throw error
      const m = new Map<string, VaultRow[]>()
      for (const row of data ?? []) {
        const list = m.get(row.employee_id) ?? []
        list.push(row as VaultRow)
        m.set(row.employee_id, list)
      }
      return m
    },
  })

  const promoteMutation = useMutation({
    mutationFn: async (employeeId: string) => {
      const { data, error } = await supabase.rpc('commercial_onboarding_admin_advance_phase', {
        p_employee_id: employeeId,
      })
      if (error) throw error
      return data as number
    },
    onSuccess: async (phase) => {
      toast.success(phase >= 4 ? 'Rep marked program complete.' : `Promoted · effective phase ${phase}.`)
      await qc.invalidateQueries({ queryKey: ['employees_rep_readiness_onboarding'] })
      await qc.invalidateQueries({ queryKey: ['rep_readiness_phases'] })
      await qc.invalidateQueries({ queryKey: ['rep_readiness_video_stats'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (!allowed) {
    return <Navigate to="/" replace />
  }

  const loading =
    employeesQ.isLoading ||
    (employeesQ.data?.length && (phaseMapQ.isLoading || videoStatsQ.isLoading || vaultQ.isLoading))

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap gap-3 text-sm">
        <Link to="/payroll" className="text-zinc-400 hover:text-white">
          ← Payroll
        </Link>
        <Link to="/hr" className="text-zinc-400 hover:text-white">
          HR workspace
        </Link>
      </div>

      <ChromeExecutiveShell
        variant="analytics"
        eyebrow="HR Admin · Onboarding gate"
        title="Rep readiness"
        subtitle="Video completion, document vault artifacts (territory map & product quiz), and controlled phase promotion — mirrors HQ Communication & Influence sign-off."
      >
        {loading ? (
          <div className="flex justify-center py-16">
            <Spinner size="md" />
          </div>
        ) : (employeesQ.data ?? []).length === 0 ? (
          <p className="text-sm text-zinc-500 py-10">
            No reps are currently in the 90-day commercial onboarding window.
          </p>
        ) : (
          <ul className="space-y-5">
            {(employeesQ.data ?? []).map((emp) => {
              const phase = phaseMapQ.data?.get(emp.id)
              const vid = videoStatsQ.data?.perEmp.get(emp.id)
              const pct = vid?.pct
              const vaultRows = vaultQ.data?.get(emp.id) ?? []
              const territory = vaultRows.filter((r) => r.document_type === 'territory_map')
              const quizzes = vaultRows.filter((r) => r.document_type === 'product_quiz')

              return (
                <li
                  key={emp.id}
                  className="rounded-2xl border border-white/[0.08] bg-black/35 p-5 shadow-inner shadow-black/50 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-semibold text-white tracking-tight">{emp.full_name}</p>
                      <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                        Started {emp.commercial_onboarding_start_date ?? '—'}
                        {emp.commercial_onboarding_phase_override != null ? (
                          <span className="ml-2 text-amber-300/90">
                            Manual phase · {emp.commercial_onboarding_phase_override}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-sm text-cyan-200/85 mt-2">
                        {phase != null && phase >= 1 ? PHASE_LABEL[Math.min(4, phase)] ?? `Phase ${phase}` : 'Phase…'}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={promoteMutation.isPending}
                      className="gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 text-white border-0 hover:opacity-95"
                      onClick={() => promoteMutation.mutate(emp.id)}
                    >
                      <Sparkles className="w-4 h-4" />
                      Promote to next phase
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-sky-500/25 bg-sky-950/20 px-4 py-3 space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-widest text-sky-200/90 flex items-center gap-1.5">
                        <GraduationCap className="w-3.5 h-3.5" />
                        Training videos
                      </p>
                      {videoStatsQ.data?.totalVideos === 0 ? (
                        <p className="text-xs text-zinc-500">No HQ refresher clips published.</p>
                      ) : (
                        <>
                          <p className="text-sm text-white tabular-nums">
                            {vid?.completed ?? 0} / {videoStatsQ.data?.totalVideos ?? 0} complete
                          </p>
                          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full transition-[width] duration-500',
                                pct === 100 ? 'bg-emerald-400' : 'bg-sky-400',
                              )}
                              style={{ width: `${pct ?? 0}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-zinc-500">{pct ?? 0}% · ties to EWA trust score</p>
                        </>
                      )}
                    </div>

                    <VaultChip
                      icon={<MapPin className="w-3.5 h-3.5 text-violet-300" />}
                      label={VAULT_ONBOARDING_LABEL.territory_map}
                      rows={territory}
                    />
                    <VaultChip
                      icon={<NotebookPen className="w-3.5 h-3.5 text-violet-300" />}
                      label={VAULT_ONBOARDING_LABEL.product_quiz}
                      rows={quizzes}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </ChromeExecutiveShell>
    </div>
  )
}

function VaultChip({
  icon,
  label,
  rows,
}: {
  icon: ReactNode
  label: string
  rows: VaultRow[]
}) {
  return (
    <div className="rounded-xl border border-violet-500/25 bg-violet-950/15 px-4 py-3 space-y-2">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-violet-200/90 flex items-center gap-1.5">
        {icon}
        Document vault · {label}
      </p>
      {rows.length === 0 ? (
        <p className="text-xs text-zinc-500">Not uploaded.</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.slice(0, 3).map((r) => (
            <li key={r.id} className="flex items-center gap-2 min-w-0">
              <a
                href={r.document_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-cyan-300 hover:underline truncate inline-flex items-center gap-1 min-w-0"
              >
                Open file <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
              </a>
              <span className="text-[10px] text-zinc-600 shrink-0 tabular-nums">{r.created_at?.slice(0, 10)}</span>
            </li>
          ))}
          {rows.length > 3 ? (
            <li className="text-[10px] text-zinc-500">+{rows.length - 3} more</li>
          ) : null}
        </ul>
      )}
    </div>
  )
}
