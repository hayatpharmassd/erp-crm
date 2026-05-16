import { useEffect, useMemo } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCircle2, ListTodo } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'
import {
  buildManagerFollowUpQueue,
  type FollowUpRow,
  type ReceivableRow,
  type VisitRowForQueue,
} from '@/modules/hife/manager/followUpQueue'
import { jubaTodayISO } from '@/modules/hife/dailyFlow/jubaDate'
import { addCalendarDaysISO } from '@/modules/hife/reporting/jubaWeek'
import {
  buildGovernanceQueueItems,
  type ContractAssignmentGovernanceRow,
  type FleetVehicleGovernanceRow,
} from '@/modules/governance/buildGovernanceQueueItems'

function useTeamRepIds(profileId: string | undefined, effectiveRole: AppRole | null) {
  return useQuery({
    queryKey: ['manager_team_rep_ids', profileId, effectiveRole],
    enabled: !!profileId && canManagerTransferFacilities(effectiveRole),
    queryFn: async () => {
      let q = supabase
        .from('profiles')
        .select('id')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
      if (effectiveRole === 'wholesale_manager' || effectiveRole === 'operations_manager') {
        q = q.eq('field_manager_profile_id', profileId!)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []).map((r) => r.id)
    },
  })
}

export default function ManagerFollowUpQueuePage() {
  const qc = useQueryClient()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)

  const teamIdsQ = useTeamRepIds(profile?.id, effectiveRole)
  const teamIds = teamIdsQ.data ?? []

  const visitsQ = useQuery({
    queryKey: ['manager_follow_up_queue', 'visits', teamIds.join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - 45)
      const { data, error } = await supabase
        .from('crm_pharmacy_smart_visits')
        .select(
          `
          id, submitted_at, facility_id, pharmacy_customer_id, profile_id, order_activation, summary_snapshot,
          crm_health_facilities(name),
          customers!crm_pharmacy_smart_visits_pharmacy_customer_id_fkey(name),
          rep:profiles!crm_pharmacy_smart_visits_profile_id_fkey(full_name)
        `,
        )
        .in('profile_id', teamIds)
        .gte('submitted_at', since.toISOString())
        .order('submitted_at', { ascending: false })
        .limit(500)
      if (error) throw error
      return (data ?? []) as VisitRowForQueue[]
    },
  })

  const flagsQ = useQuery({
    queryKey: ['manager_follow_up_queue', 'flags', teamIds.join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      let q = supabase
        .from('crm_rep_manager_follow_ups')
        .select(
          `
          id, created_at, kind, title, detail, facility_id, pharmacy_customer_id, profile_id,
          facility:crm_health_facilities(name),
          pharmacy:customers!crm_rep_manager_follow_ups_pharmacy_customer_id_fkey(name),
          rep:profiles!crm_rep_manager_follow_ups_profile_id_fkey(full_name)
        `,
        )
        .in('profile_id', teamIds)
        .is('resolved_at', null)
        .order('created_at', { ascending: false })
      if (effectiveRole === 'wholesale_manager' || effectiveRole === 'operations_manager') {
        q = q.or(`manager_profile_id.eq.${user!.id},manager_profile_id.is.null`)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as FollowUpRow[]
    },
  })

  const pharmacyNamesQ = useQuery({
    queryKey: ['manager_follow_up_queue', 'pharm_names', teamIds.join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data: access, error: e1 } = await supabase
        .from('crm_rep_facility_access')
        .select('facility_id')
        .in('profile_id', teamIds)
      if (e1) throw e1
      const facIds = [...new Set((access ?? []).map((r) => r.facility_id))]
      if (facIds.length === 0) return new Map<string, string>()
      const { data: links, error: e2 } = await supabase
        .from('crm_facility_pharmacies')
        .select('pharmacy_customer_id, customers(name)')
        .in('facility_id', facIds)
      if (e2) throw e2
      const m = new Map<string, string>()
      for (const row of links ?? []) {
        const name = (row.customers as { name?: string } | null)?.name
        if (name) m.set(row.pharmacy_customer_id, name)
      }
      return m
    },
  })

  const fleetGovQ = useQuery({
    queryKey: ['manager_follow_up_queue', 'fleet_gov', teamIds.join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_vehicles')
        .select(
          'id, label, plate, country_code, insurance_expiry, sticker_expiry, fire_extinguisher_expiry, assigned_profile_id, last_odometer_km, last_service_km, assignee:profiles!fleet_vehicles_assigned_profile_id_fkey(full_name)',
        )
        .in('assigned_profile_id', teamIds)
      if (error) throw error
      return (data ?? []) as FleetVehicleGovernanceRow[]
    },
  })

  const contractsGovQ = useQuery({
    queryKey: ['manager_follow_up_queue', 'contracts_gov', teamIds.join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('hr_contract_assignments')
        .select(
          'id, expires_at, signed_at, profile_id, rep:profiles!hr_contract_assignments_profile_id_fkey(full_name), template:hr_contract_templates(title, country_code)',
        )
        .in('profile_id', teamIds)
      if (error) throw error
      return (data ?? []) as ContractAssignmentGovernanceRow[]
    },
  })

  const receivablesQ = useQuery({
    queryKey: ['manager_follow_up_queue', 'receivables'],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('receivables')
        .select('id, customer_name, outstanding_usd, status, due_date, description')
        .eq('status', 'overdue')
        .gt('outstanding_usd', 0)
        .is('deleted_at', null)
        .limit(200)
      if (error) throw error
      return (data ?? []) as ReceivableRow[]
    },
  })

  useEffect(() => {
    if (!allowed || !user?.id) return
    const run = async () => {
      try {
        await supabase.rpc('governance_send_daily_digest_if_eligible')
      } catch {
        /* RPC may be absent until migration is applied */
      }
    }
    void run()
  }, [allowed, user?.id])

  const queue = useMemo(() => {
    if (!visitsQ.data || !flagsQ.data || !receivablesQ.data || !pharmacyNamesQ.data) return []
    if (teamIds.length > 0 && (fleetGovQ.isPending || contractsGovQ.isPending)) return []
    const names = new Set(
      [...pharmacyNamesQ.data.values()].map((n) => n.trim().toLowerCase()),
    )
    const recvFiltered = receivablesQ.data.filter((r) => names.has(r.customer_name.trim().toLowerCase()))
    const today = jubaTodayISO()
    const horizon = addCalendarDaysISO(today, 30)
    const gov = buildGovernanceQueueItems({
      fleet: fleetGovQ.data ?? [],
      contracts: contractsGovQ.data ?? [],
      today,
      horizonEnd: horizon,
    })
    return buildManagerFollowUpQueue({
      visits: visitsQ.data,
      repFlags: flagsQ.data,
      receivables: recvFiltered,
      pharmacyNameById: pharmacyNamesQ.data,
      governanceItems: gov,
    })
  }, [
    visitsQ.data,
    flagsQ.data,
    receivablesQ.data,
    pharmacyNamesQ.data,
    fleetGovQ.data,
    contractsGovQ.data,
    fleetGovQ.isPending,
    contractsGovQ.isPending,
    teamIds.length,
  ])

  const resolveFlag = useMutation({
    mutationFn: async (id: string) => {
      if (!user?.id) throw new Error('Sign in required.')
      const { error } = await supabase
        .from('crm_rep_manager_follow_ups')
        .update({ resolved_at: new Date().toISOString(), resolved_by: user.id })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Marked done.')
      void qc.invalidateQueries({ queryKey: ['manager_follow_up_queue'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!allowed || !user?.id) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  const loading =
    teamIdsQ.isLoading ||
    visitsQ.isLoading ||
    flagsQ.isLoading ||
    receivablesQ.isLoading ||
    pharmacyNamesQ.isLoading ||
    (teamIds.length > 0 && (fleetGovQ.isLoading || contractsGovQ.isLoading))

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Sales manager · Execution"
          title="Priority follow-up queue"
          subtitle="Auto-built from pharmacy visits, receivables, rep flags, and zero-cost governance (fleet insurance/sticker + HR contract expiries in the next 30 days). A daily digest notification fires once per day when items exist."
        >
          <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
            ← CRM home
          </Link>

          {teamIds.length === 0 ? (
            <p className="text-sm text-zinc-400">
              No reps on your roster — set Field manager on each rep in Admin → Users.
            </p>
          ) : loading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="rounded-2xl border border-white/[0.08] bg-black/35 overflow-hidden">
              <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
                <ListTodo className="w-4 h-4 text-amber-400 shrink-0" aria-hidden />
                <p className="text-sm font-semibold text-white">Open items</p>
                <span className="text-[11px] text-zinc-500 ml-auto tabular-nums">{queue.length}</span>
              </div>
              <ul className="divide-y divide-white/[0.06] max-h-[560px] overflow-auto">
                {queue.length === 0 ? (
                  <li className="px-4 py-10 text-center text-sm text-zinc-500">Queue is clear.</li>
                ) : (
                  queue.map((item) => (
                    <li key={item.key} className="px-4 py-3 text-sm">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium text-white">{item.title}</p>
                          <p className="text-xs text-zinc-400 mt-1">{item.detail}</p>
                          <p className="text-[10px] text-zinc-500 mt-1 uppercase tracking-wide">
                            {item.category.replace(/_/g, ' ')} · {item.source} ·{' '}
                            {new Date(item.occurred_at).toLocaleString()}
                          </p>
                        </div>
                        {item.follow_up_id ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="shrink-0 border-emerald-500/40 text-emerald-200"
                            disabled={resolveFlag.isPending}
                            onClick={() => resolveFlag.mutate(item.follow_up_id!)}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" aria-hidden />
                            Resolve
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
