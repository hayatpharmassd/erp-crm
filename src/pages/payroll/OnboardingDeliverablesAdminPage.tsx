import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ExternalLink, GraduationCap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagePayrollStaff } from '@/modules/payroll/payrollStaffAccess'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage } from '@/lib/utils'
import type { Database } from '@/types/database'

type DeliverableRow = Database['public']['Tables']['crm_onboarding_deliverables']['Row']
type ReviewStatus = Database['public']['Enums']['crm_onboarding_review_status']

const KIND_LABEL: Record<Database['public']['Enums']['crm_onboarding_deliverable_kind'], string> = {
  territory_map_upload: 'Territory map',
  field_video_pitch: 'Field video',
  phase_reflection_video: 'Phase reflection',
}

export default function OnboardingDeliverablesAdminPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const allowed = canManagePayrollStaff(effectiveRole)

  const employeesQ = useQuery({
    queryKey: ['employees_commercial_onboarding_active'],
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
      return data ?? []
    },
  })

  const deliverablesQ = useQuery({
    queryKey: ['crm_onboarding_deliverables_admin', (employeesQ.data ?? []).map((e) => e.id).join(',')],
    enabled: allowed && employeesQ.isSuccess,
    queryFn: async (): Promise<DeliverableRow[]> => {
      const ids = (employeesQ.data ?? []).map((e) => e.id)
      if (ids.length === 0) return []
      const { data, error } = await supabase
        .from('crm_onboarding_deliverables')
        .select('*')
        .in('employee_id', ids)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as DeliverableRow[]
    },
  })

  const phaseQ = useQuery({
    queryKey: ['onboarding_admin_phases', (employeesQ.data ?? []).map((e) => e.id).join(',')],
    enabled: allowed && employeesQ.isSuccess && (employeesQ.data ?? []).length > 0,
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

  const graduateMutation = useMutation({
    mutationFn: async (employeeId: string) => {
      const { data, error } = await supabase.rpc('commercial_onboarding_admin_advance_phase', {
        p_employee_id: employeeId,
      })
      if (error) throw error
      return data as number
    },
    onSuccess: async (phase) => {
      toast.success(phase >= 4 ? 'Rep marked program complete.' : `Advanced to phase ${phase}.`)
      await qc.invalidateQueries({ queryKey: ['employees_commercial_onboarding_active'] })
      await qc.invalidateQueries({ queryKey: ['onboarding_admin_phases'] })
      await qc.invalidateQueries({ queryKey: ['crm_onboarding_deliverables_admin'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const reviewMutation = useMutation({
    mutationFn: async ({
      id,
      review_status,
      admin_notes,
    }: {
      id: string
      review_status: ReviewStatus
      admin_notes: string | null
    }) => {
      const { error } = await supabase
        .from('crm_onboarding_deliverables')
        .update({
          review_status,
          admin_notes,
          reviewed_at: new Date().toISOString(),
          reviewed_by: profile?.id ?? null,
        })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Deliverable updated.')
      await qc.invalidateQueries({ queryKey: ['crm_onboarding_deliverables_admin'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const byEmployee = useMemo(() => {
    const m = new Map<string, DeliverableRow[]>()
    for (const d of deliverablesQ.data ?? []) {
      const arr = m.get(d.employee_id) ?? []
      arr.push(d)
      m.set(d.employee_id, arr)
    }
    return m
  }, [deliverablesQ.data])

  if (!allowed) {
    return <Navigate to="/" replace />
  }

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
        eyebrow="Onboarding sign-off"
        title="Review deliverables"
        subtitle="Watch territory walkthroughs, field videos, and reflection clips. Approve artifacts, request revisions, or graduate the rep to the next 90-day phase when quality bar is met."
      >
        {employeesQ.isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="md" />
          </div>
        ) : (employeesQ.data ?? []).length === 0 ? (
          <p className="text-sm text-zinc-500">No active commercial onboarding cohorts (no start date or already completed).</p>
        ) : (
          <div className="space-y-10">
            {(employeesQ.data ?? []).map((emp) => (
              <EmployeeReviewBlock
                key={emp.id}
                employee={emp}
                deliverables={byEmployee.get(emp.id) ?? []}
                phase={phaseQ.data?.get(emp.id) ?? null}
                phaseLoading={phaseQ.isLoading}
                onGraduate={() => graduateMutation.mutate(emp.id)}
                graduatePending={graduateMutation.isPending}
                onReview={(id, status, notes) => reviewMutation.mutate({ id, review_status: status, admin_notes: notes })}
                reviewPending={reviewMutation.isPending}
              />
            ))}
          </div>
        )}
      </ChromeExecutiveShell>
    </div>
  )
}

function EmployeeReviewBlock({
  employee,
  deliverables,
  phase,
  phaseLoading,
  onGraduate,
  graduatePending,
  onReview,
  reviewPending,
}: {
  employee: {
    id: string
    full_name: string
    profile_id: string | null
    commercial_onboarding_start_date: string | null
    commercial_onboarding_phase_override: number | null
  }
  deliverables: DeliverableRow[]
  phase: number | null
  phaseLoading: boolean
  onGraduate: () => void
  graduatePending: boolean
  onReview: (id: string, status: ReviewStatus, notes: string | null) => void
  reviewPending: boolean
}) {
  const [notesById, setNotesById] = useState<Record<string, string>>({})

  return (
    <div className="rounded-xl border border-white/[0.08] bg-black/35 p-5 space-y-4 shadow-inner shadow-black/40">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-semibold text-white">{employee.full_name}</p>
          <p className="text-xs text-zinc-500 mt-1">
            Started {employee.commercial_onboarding_start_date ?? '—'}
            {employee.commercial_onboarding_phase_override != null ? (
              <span className="ml-2 text-amber-300/90">Manual phase lock · {employee.commercial_onboarding_phase_override}</span>
            ) : null}
          </p>
          <p className="text-sm text-cyan-300/90 mt-2">
            {phaseLoading ? 'Phase …' : phase != null ? `Computed phase · ${phase}` : 'Phase unavailable'}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-emerald-500/35 text-emerald-200 hover:bg-emerald-950/35 gap-2"
          disabled={graduatePending}
          onClick={onGraduate}
        >
          <GraduationCap className="w-4 h-4" />
          Graduate phase
        </Button>
      </div>

      {deliverables.length === 0 ? (
        <p className="text-xs text-zinc-500">No uploads yet.</p>
      ) : (
        <ul className="space-y-4">
          {deliverables.map((d) => (
            <li key={d.id} className="rounded-lg border border-white/[0.06] bg-white/[0.03] p-4 space-y-3">
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">{KIND_LABEL[d.kind]}</p>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    Phase at submit · {d.phase_at_submit} · {new Date(d.created_at).toLocaleString()}
                  </p>
                  <p className="text-xs text-zinc-300 mt-2 capitalize">
                    Review · <span className="text-white">{d.review_status.replace(/_/g, ' ')}</span>
                  </p>
                  {d.original_filename ? (
                    <p className="text-[11px] text-zinc-500 mt-1">{d.original_filename}</p>
                  ) : null}
                </div>
                <OpenFileButton path={d.storage_path} />
              </div>
              {d.admin_notes ? <p className="text-xs text-amber-200/80 bg-amber-950/20 rounded px-2 py-1">Note: {d.admin_notes}</p> : null}
              <div className="space-y-1.5">
                <Label className="text-zinc-500 text-[10px] uppercase">Admin note</Label>
                <Textarea
                  rows={2}
                  className="bg-black/40 border-white/10 text-sm"
                  value={notesById[d.id] ?? ''}
                  onChange={(e) => setNotesById((m) => ({ ...m, [d.id]: e.target.value }))}
                  placeholder="Optional feedback for the rep"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-emerald-500/30 text-emerald-200"
                  disabled={reviewPending}
                  onClick={() => onReview(d.id, 'approved', notesById[d.id]?.trim() || null)}
                >
                  Approve
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-rose-500/30 text-rose-200"
                  disabled={reviewPending}
                  onClick={() => onReview(d.id, 'needs_revision', notesById[d.id]?.trim() || null)}
                >
                  Needs revision
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function OpenFileButton({ path }: { path: string }) {
  const openQ = useQuery({
    queryKey: ['onboarding_signed_url', path],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('onboarding-deliverables').createSignedUrl(path, 3600)
      if (error) throw error
      return data.signedUrl
    },
  })
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      className="bg-white/10 shrink-0"
      disabled={openQ.isLoading || !openQ.data}
      onClick={() => {
        if (openQ.data) window.open(openQ.data, '_blank', 'noopener,noreferrer')
      }}
    >
      <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
      {openQ.isLoading ? 'Preparing…' : 'Open file'}
    </Button>
  )
}
