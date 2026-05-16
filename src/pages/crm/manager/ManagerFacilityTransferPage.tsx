import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowRightLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'

type RepMini = { id: string; full_name: string | null; email: string | null }

export default function ManagerFacilityTransferPage() {
  const qc = useQueryClient()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)

  const [fromRepId, setFromRepId] = useState('')
  const [toRepId, setToRepId] = useState('')
  const [facilityId, setFacilityId] = useState('')

  const teamRepsQ = useQuery({
    queryKey: ['manager_team_reps', profile?.id, effectiveRole],
    enabled: allowed && !!profile?.id,
    queryFn: async () => {
      let q = supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
      if (effectiveRole === 'wholesale_manager' || effectiveRole === 'operations_manager') {
        q = q.eq('field_manager_profile_id', profile!.id)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as RepMini[]
    },
  })

  const fromFacilitiesQ = useQuery({
    queryKey: ['manager_rep_facilities', fromRepId],
    enabled: !!fromRepId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_rep_facility_access')
        .select('facility_id, crm_health_facilities(id,name)')
        .eq('profile_id', fromRepId)
      if (error) throw error
      return (data ?? []) as {
        facility_id: string
        crm_health_facilities: { id: string; name: string } | null
      }[]
    },
  })

  const transferMutation = useMutation({
    mutationFn: async () => {
      if (!fromRepId || !toRepId || !facilityId) throw new Error('Pick both reps and a facility.')
      if (fromRepId === toRepId) throw new Error('Choose different reps.')

      const { error: delErr } = await supabase
        .from('crm_rep_facility_access')
        .delete()
        .eq('profile_id', fromRepId)
        .eq('facility_id', facilityId)
      if (delErr) throw delErr

      const { error: insErr } = await supabase.from('crm_rep_facility_access').insert({
        profile_id: toRepId,
        facility_id: facilityId,
      })
      if (insErr) throw insErr
    },
    onSuccess: () => {
      toast.success('Facility reassigned.')
      void qc.invalidateQueries({ queryKey: ['manager_rep_facilities'] })
      void qc.invalidateQueries({ queryKey: ['crm_rep_facility_matrix'] })
      void qc.invalidateQueries({ queryKey: ['crm_rep_facility_access'] })
      setFacilityId('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const reps = teamRepsQ.data ?? []
  const facilityChoices = useMemo(() => {
    const rows = fromFacilitiesQ.data ?? []
    return rows.map((r) => ({
      id: r.facility_id,
      name: r.crm_health_facilities?.name ?? r.facility_id.slice(0, 8),
    }))
  }, [fromFacilitiesQ.data])

  if (!allowed || !user?.id) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Sales manager · Territory"
          title="Facility reassignment"
          subtitle="Move a compound authorization from one rep on your roster to another to settle overlaps — mirrors Admin assignments with manager scope."
        >
          <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
            ← CRM home
          </Link>

          {teamRepsQ.isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner size="md" />
            </div>
          ) : reps.length === 0 ? (
            <p className="text-sm text-zinc-400">
              No reps linked to your roster. Ask Admin to set each rep&apos;s{' '}
              <span className="text-zinc-200">field manager</span> to your profile.
            </p>
          ) : (
            <div className="grid gap-6 max-w-xl">
              <div className="space-y-2">
                <Label className="text-zinc-300">From rep</Label>
                <Select
                  value={fromRepId || '__none__'}
                  onValueChange={(v) => {
                    setFromRepId(v === '__none__' ? '' : v)
                    setFacilityId('')
                  }}
                >
                  <SelectTrigger className="bg-black/40 border-white/10 text-white">
                    <SelectValue placeholder="Select source rep" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select…</SelectItem>
                    {reps.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.full_name ?? r.email ?? r.id.slice(0, 8)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-300">To rep</Label>
                <Select value={toRepId || '__none__'} onValueChange={(v) => setToRepId(v === '__none__' ? '' : v)}>
                  <SelectTrigger className="bg-black/40 border-white/10 text-white">
                    <SelectValue placeholder="Select destination rep" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select…</SelectItem>
                    {reps.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.full_name ?? r.email ?? r.id.slice(0, 8)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-zinc-300">Facility to transfer</Label>
                <Select
                  value={facilityId || '__none__'}
                  onValueChange={(v) => setFacilityId(v === '__none__' ? '' : v)}
                  disabled={!fromRepId || fromFacilitiesQ.isLoading}
                >
                  <SelectTrigger className="bg-black/40 border-white/10 text-white">
                    <SelectValue placeholder={fromRepId ? 'Pick facility…' : 'Pick source rep first'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Select…</SelectItem>
                    {facilityChoices.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Button
                type="button"
                disabled={transferMutation.isPending || !fromRepId || !toRepId || !facilityId}
                onClick={() => transferMutation.mutate()}
                className="gap-2"
              >
                <ArrowRightLeft className="w-4 h-4" aria-hidden />
                Transfer facility access
              </Button>
            </div>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
