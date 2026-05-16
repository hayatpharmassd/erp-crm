import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Building2, ChevronRight, Users2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { Database } from '@/types/database'
import Spinner from '@/components/ui/Spinner'
import { cn } from '@/lib/utils'

type FacilityRow = Database['public']['Tables']['crm_health_facilities']['Row']
type RepMini = { id: string; full_name: string | null; email: string | null; app_role: string }

export default function RepAssignmentAdminPage() {
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const qc = useQueryClient()
  const [facilityFilter, setFacilityFilter] = useState('')
  const [repFilter, setRepFilter] = useState('')

  const facilitiesQ = useQuery({
    queryKey: ['crm_health_facilities_admin'],
    queryFn: async () => {
      const { data, error } = await supabase.from('crm_health_facilities').select('*').order('name')
      if (error) throw error
      return (data ?? []) as FacilityRow[]
    },
  })

  const repsQ = useQuery({
    queryKey: ['profiles_field_reps'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, app_role')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
      if (error) throw error
      return (data ?? []) as RepMini[]
    },
  })

  const matrixQ = useQuery({
    queryKey: ['crm_rep_facility_matrix'],
    queryFn: async () => {
      const { data, error } = await supabase.from('crm_rep_facility_access').select('profile_id, facility_id')
      if (error) throw error
      const map = new Map<string, Set<string>>()
      for (const row of data ?? []) {
        if (!map.has(row.profile_id)) map.set(row.profile_id, new Set())
        map.get(row.profile_id)!.add(row.facility_id)
      }
      return map
    },
  })

  const toggleMutation = useMutation({
    mutationFn: async (args: { profile_id: string; facility_id: string; assign: boolean }) => {
      if (args.assign) {
        const { error } = await supabase.from('crm_rep_facility_access').insert({
          profile_id: args.profile_id,
          facility_id: args.facility_id,
        })
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('crm_rep_facility_access')
          .delete()
          .eq('profile_id', args.profile_id)
          .eq('facility_id', args.facility_id)
        if (error) throw error
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_rep_facility_matrix'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const facilities = useMemo(() => {
    const q = facilityFilter.trim().toLowerCase()
    const rows = facilitiesQ.data ?? []
    if (!q) return rows
    return rows.filter((f) => f.name.toLowerCase().includes(q))
  }, [facilitiesQ.data, facilityFilter])

  const reps = useMemo(() => {
    const q = repFilter.trim().toLowerCase()
    const rows = repsQ.data ?? []
    if (!q) return rows
    return rows.filter(
      (r) =>
        (r.full_name ?? '').toLowerCase().includes(q) ||
        (r.email ?? '').toLowerCase().includes(q),
    )
  }, [repsQ.data, repFilter])

  if (effectiveRole !== 'admin' && effectiveRole !== 'ceo') {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  const matrix = matrixQ.data ?? new Map<string, Set<string>>()

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Administration · Territory scope"
          title="Rep assignment matrix"
          subtitle="Authorize which field identities may execute pharmacy-first smart visits at each compound site. Row toggles persist immediately to crm_rep_facility_access."
        >
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <Link
              to="/crm/admin/facilities"
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-200/90 hover:text-cyan-100 transition-colors"
            >
              Facility graph <ChevronRight className="w-3.5 h-3.5" />
            </Link>
            <div className="flex flex-wrap gap-2">
              <Input
                placeholder="Filter facilities…"
                value={facilityFilter}
                onChange={(e) => setFacilityFilter(e.target.value)}
                className="h-9 w-44 bg-black/35 border-white/10 text-sm"
              />
              <Input
                placeholder="Filter reps…"
                value={repFilter}
                onChange={(e) => setRepFilter(e.target.value)}
                className="h-9 w-44 bg-black/35 border-white/10 text-sm"
              />
            </div>
          </div>

          {facilitiesQ.isLoading || repsQ.isLoading || matrixQ.isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="rounded-xl border border-white/[0.07] bg-black/25 overflow-hidden">
              <div className="overflow-x-auto max-h-[min(72vh,920px)] overflow-y-auto">
                <table className="w-max min-w-full text-sm border-collapse">
                  <thead className="sticky top-0 z-20 bg-zinc-950/95 backdrop-blur-sm border-b border-white/10">
                    <tr>
                      <th className="sticky left-0 z-30 bg-zinc-950/95 px-3 py-3 text-left text-[10px] font-semibold uppercase tracking-widest text-zinc-500 border-r border-white/10 min-w-[200px]">
                        <span className="inline-flex items-center gap-2 text-zinc-300">
                          <Users2 className="w-4 h-4 text-cyan-300/90" />
                          Field rep
                        </span>
                      </th>
                      {facilities.map((f) => (
                        <th
                          key={f.id}
                          className="px-1.5 py-2 text-center text-[10px] font-medium text-zinc-400 border-l border-white/[0.06] w-[84px] max-w-[84px] align-bottom"
                          title={f.name}
                        >
                          <span className="inline-flex flex-col items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-amber-200/80 shrink-0" />
                            <span className="line-clamp-3 leading-tight break-words hyphens-auto">{f.name}</span>
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reps.map((r) => (
                      <tr key={r.id} className="border-t border-white/[0.06] hover:bg-white/[0.02]">
                        <td className="sticky left-0 z-10 bg-zinc-950/90 px-3 py-2 border-r border-white/10">
                          <p className="font-medium text-zinc-100 truncate max-w-[200px]">{r.full_name ?? r.email}</p>
                          <p className="text-[10px] text-zinc-500 truncate">{r.app_role.replace(/_/g, ' ')}</p>
                        </td>
                        {facilities.map((f) => {
                          const checked = matrix.get(r.id)?.has(f.id) ?? false
                          return (
                            <td key={f.id} className="border-l border-white/[0.05] text-center p-1">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-white/20 bg-black/50 accent-cyan-400 cursor-pointer"
                                checked={checked}
                                disabled={toggleMutation.isPending}
                                onChange={(e) =>
                                  toggleMutation.mutate({
                                    profile_id: r.id,
                                    facility_id: f.id,
                                    assign: e.target.checked,
                                  })
                                }
                                aria-label={`${r.full_name ?? r.email} at ${f.name}`}
                              />
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {reps.length === 0 || facilities.length === 0 ? (
                <p className={cn('p-4 text-xs text-zinc-500 text-center')}>
                  {reps.length === 0 ? 'No active SR/MR profiles.' : 'No facilities — create sites in Facility graph.'}
                </p>
              ) : null}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="border-white/15 bg-transparent" asChild>
              <Link to="/crm/admin/facilities">Open facility graph</Link>
            </Button>
          </div>
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
