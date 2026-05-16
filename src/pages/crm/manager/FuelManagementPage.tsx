import { Link, Navigate } from 'react-router-dom'
import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCircle2, Circle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'
import { fuelIncludedInSalary, weeklyPerformanceFuelUsd, type RepVehicleType } from '@/modules/governance/fuelPayout'
import { useManagerTeamRepIds } from '@/modules/governance/useManagerTeamRepIds'
import { jubaWeekMondayISO } from '@/modules/hife/reporting/jubaWeek'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { getErrorMessage } from '@/lib/utils'

type RepRow = {
  id: string
  full_name: string
  app_role: string
  vehicle_type: RepVehicleType
  fuel_included_in_salary: boolean
  exclude_from_fuel_payout: boolean | null
}

type FuelWeekCell = {
  id: string
  amount_usd: number
  status: string
  rejection_reason: string | null
}

type PendingAdvance = {
  id: string
  profile_id: string
  amount_usd: number
  week_start_date: string
  visit_count_snapshot: number
}

function repFuelBlocked(r: RepRow): boolean {
  return fuelIncludedInSalary(r) || !!r.exclude_from_fuel_payout
}

export default function FuelManagementPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)

  const teamQ = useManagerTeamRepIds(profile?.id, effectiveRole)
  const teamIds = teamQ.data ?? []
  const weekStart = useMemo(() => jubaWeekMondayISO(), [])
  const teamKey = [...teamIds].sort().join(',')

  const [rejectId, setRejectId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  const bundleQ = useQuery({
    queryKey: ['fuel_management_bundle', teamKey, weekStart],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data: reps, error: er } = await supabase
        .from('profiles')
        .select('id, full_name, app_role, vehicle_type, fuel_included_in_salary, exclude_from_fuel_payout')
        .in('id', teamIds)
      if (er) throw er
      const list = (reps ?? []) as RepRow[]

      const since = new Date()
      since.setDate(since.getDate() - 7)
      const sinceIso = since.toISOString()

      const [pharm, doc, fuelWeekRows, pendingRows] = await Promise.all([
        supabase.from('crm_pharmacy_smart_visits').select('profile_id').gte('submitted_at', sinceIso).in('profile_id', teamIds),
        supabase.from('crm_doctor_smart_visits').select('profile_id').gte('submitted_at', sinceIso).in('profile_id', teamIds),
        supabase
          .from('fuel_advances')
          .select('id, profile_id, amount_usd, week_start_date, status, rejection_reason')
          .eq('week_start_date', weekStart)
          .in('profile_id', teamIds),
        supabase
          .from('fuel_advances')
          .select('id, profile_id, amount_usd, week_start_date, visit_count_snapshot')
          .eq('status', 'pending')
          .in('profile_id', teamIds),
      ])
      if (pharm.error) throw pharm.error
      if (doc.error) throw doc.error
      if (fuelWeekRows.error) throw fuelWeekRows.error
      if (pendingRows.error) throw pendingRows.error

      const visitCount = new Map<string, number>()
      for (const r of pharm.data ?? []) {
        const id = r.profile_id
        visitCount.set(id, (visitCount.get(id) ?? 0) + 1)
      }
      for (const r of doc.data ?? []) {
        const id = r.profile_id
        visitCount.set(id, (visitCount.get(id) ?? 0) + 1)
      }

      const fuelWeek = new Map<string, FuelWeekCell>()
      for (const r of fuelWeekRows.data ?? []) {
        const n = typeof r.amount_usd === 'string' ? parseFloat(r.amount_usd) : Number(r.amount_usd)
        fuelWeek.set(r.profile_id, {
          id: r.id,
          amount_usd: Number.isFinite(n) ? n : 0,
          status: String(r.status ?? ''),
          rejection_reason: r.rejection_reason ?? null,
        })
      }

      const pending = (pendingRows.data ?? []) as PendingAdvance[]

      return { reps: list, visitCount, fuelWeek, pending }
    },
  })

  const approveM = useMutation({
    mutationFn: async (advanceId: string) => {
      const { data, error } = await supabase.rpc('approve_performance_fuel_advance', { p_advance_id: advanceId })
      if (error) throw error
      const j = data as { ok?: boolean; reason?: string }
      if (!j?.ok) throw new Error(j.reason ?? 'Could not approve.')
    },
    onSuccess: () => {
      toast.success('Fuel advance approved for payout.')
      void qc.invalidateQueries({ queryKey: ['fuel_management_bundle'] })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  const rejectM = useMutation({
    mutationFn: async ({ advanceId, reason }: { advanceId: string; reason: string }) => {
      const { data, error } = await supabase.rpc('reject_performance_fuel_advance', {
        p_advance_id: advanceId,
        p_reason: reason,
      })
      if (error) throw error
      const j = data as { ok?: boolean; reason?: string }
      if (!j?.ok) throw new Error(j.reason ?? 'Could not reject.')
    },
    onSuccess: () => {
      toast.success('Advance rejected.')
      setRejectId(null)
      setRejectReason('')
      void qc.invalidateQueries({ queryKey: ['fuel_management_bundle'] })
    },
    onError: (e: unknown) => toast.error(getErrorMessage(e)),
  })

  const nameById = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of bundleQ.data?.reps ?? []) m.set(r.id, r.full_name)
    return m
  }, [bundleQ.data?.reps])

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <>
      <div className="space-y-6 max-w-5xl">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Governance · Fuel"
          title="Fuel management & payout approval"
          subtitle="Weekly performance fuel (Car USD 50 · Motorbike USD 15): reps on a fixed/salary fuel package are filtered out. Active reps (≥1 smart visit in 7 days) may request; you authorize pending rows before finance release."
        >
          <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
            ← CRM home
          </Link>

          {teamQ.isLoading || bundleQ.isLoading ? (
            <Spinner size="md" />
          ) : teamIds.length === 0 ? (
            <p className="text-sm text-zinc-400">No reps on your roster.</p>
          ) : (
            <div className="space-y-8">
              {(bundleQ.data?.pending ?? []).length > 0 ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.08] p-4 space-y-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-200/95">
                    Payout approval queue
                  </p>
                  <ul className="space-y-3 text-sm">
                    {(bundleQ.data?.pending ?? []).map((p) => {
                      const repName = nameById.get(p.profile_id) ?? p.profile_id
                      const visits = bundleQ.data?.visitCount.get(p.profile_id) ?? 0
                      const active = visits >= 1
                      return (
                        <li
                          key={p.id}
                          className="flex flex-col gap-2 rounded-lg border border-white/10 bg-black/30 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-medium text-white">{repName}</p>
                            <p className="text-xs text-zinc-400 tabular-nums">
                              Week {p.week_start_date} · USD {Number(p.amount_usd).toFixed(2)} · snapshot{' '}
                              {p.visit_count_snapshot} visits · current 7d: {visits}{' '}
                              {!active ? <span className="text-rose-300">(inactive — reject)</span> : null}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2 shrink-0">
                            <Button
                              type="button"
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-500 text-white border-0"
                              disabled={approveM.isPending || !active}
                              title={!active ? 'Rep has no visits in the last 7 days — reject or wait.' : undefined}
                              onClick={() => approveM.mutate(p.id)}
                            >
                              Approve
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => setRejectId(p.id)}>
                              Reject
                            </Button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : (
                <p className="text-xs text-zinc-500">No pending performance fuel advances for your roster.</p>
              )}

              <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
                <table className="w-full text-left text-xs text-zinc-300">
                  <thead className="border-b border-white/10 bg-black/40 text-zinc-500 uppercase tracking-wide">
                    <tr>
                      <th className="px-3 py-2 font-medium">Rep</th>
                      <th className="px-3 py-2 font-medium">Role</th>
                      <th className="px-3 py-2 font-medium">Vehicle</th>
                      <th className="px-3 py-2 font-medium">Activity (7d)</th>
                      <th className="px-3 py-2 font-medium">Suggested payout</th>
                      <th className="px-3 py-2 font-medium">This week advance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(bundleQ.data?.reps ?? []).map((r) => {
                      const visits = bundleQ.data?.visitCount.get(r.id) ?? 0
                      const active = visits >= 1
                      const blocked = repFuelBlocked(r)
                      const suggested = blocked ? null : weeklyPerformanceFuelUsd(r.vehicle_type)
                      const cell = bundleQ.data?.fuelWeek.get(r.id)
                      return (
                        <tr key={r.id} className="border-b border-white/[0.06]">
                          <td className="px-3 py-2 text-white">{r.full_name}</td>
                          <td className="px-3 py-2">{r.app_role.replace(/_/g, ' ')}</td>
                          <td className="px-3 py-2 capitalize">{r.vehicle_type}</td>
                          <td className="px-3 py-2">
                            {active ? (
                              <span className="inline-flex items-center gap-1 text-emerald-400">
                                <CheckCircle2 className="h-4 w-4" aria-hidden />
                                {visits} visit{visits === 1 ? '' : 's'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-zinc-500">
                                <Circle className="h-4 w-4" aria-hidden />
                                None
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {fuelIncludedInSalary(r) ? (
                              <span className="text-amber-200/90">In salary</span>
                            ) : r.exclude_from_fuel_payout ? (
                              <span className="text-amber-200/90">Fixed package</span>
                            ) : suggested != null ? (
                              `$${suggested.toFixed(2)}`
                            ) : (
                              <span className="text-zinc-500">— (set vehicle)</span>
                            )}
                          </td>
                          <td className="px-3 py-2 max-w-[200px]">
                            {!cell ? (
                              <span className="text-zinc-500">—</span>
                            ) : cell.status === 'pending' ? (
                              <span className="text-amber-200">Pending USD {cell.amount_usd.toFixed(2)}</span>
                            ) : cell.status === 'rejected' ? (
                              <span className="text-rose-300">
                                Rejected
                                {cell.rejection_reason ? (
                                  <span className="block text-[10px] text-rose-200/80 mt-0.5 leading-snug">
                                    {cell.rejection_reason}
                                  </span>
                                ) : null}
                              </span>
                            ) : (
                              <span className="text-emerald-300">
                                {cell.status === 'approved' || cell.status === 'paid' ? 'Authorized' : cell.status} USD{' '}
                                {cell.amount_usd.toFixed(2)}
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </ChromeExecutiveShell>
      </div>

      <Dialog open={!!rejectId} onOpenChange={(o) => !o && setRejectId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject fuel advance</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="fuel-reject-reason">Reason (optional)</Label>
            <Textarea
              id="fuel-reject-reason"
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Shown on the rep’s fuel row for this week where supported."
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setRejectId(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={rejectM.isPending || !rejectId}
              onClick={() => {
                if (!rejectId) return
                rejectM.mutate({ advanceId: rejectId, reason: rejectReason.trim() })
              }}
            >
              {rejectM.isPending ? 'Rejecting…' : 'Confirm reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </>
    </HifeCrmGate>
  )
}
