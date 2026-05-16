import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import type { AppRole } from '@/types'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import { useManagerTeamRepIds } from '@/modules/governance/useManagerTeamRepIds'

const SERVICE_WARN_KM = 4500

type VehicleRow = {
  id: string
  label: string
  last_odometer_km: number | null
  last_service_km: number | null
  rep: { full_name: string | null } | null
}

/**
 * Surfaces assigned fleet vehicles on the manager roster whose odometer − last service exceeds the governance threshold.
 */
export default function ManagerRosterServiceWarningStrip({ className }: { className?: string }) {
  const { profile, effectiveRole } = useAuth()
  const role = effectiveRole as AppRole | null
  const teamQ = useManagerTeamRepIds(profile?.id, role)
  const teamIds = teamQ.data ?? []
  const allowed = canManagerTransferFacilities(role)

  const q = useQuery({
    queryKey: ['manager_roster_service_warn', teamIds.slice().sort().join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_vehicles')
        .select(
          'id, label, last_odometer_km, last_service_km, rep:profiles!fleet_vehicles_assigned_profile_id_fkey(full_name)',
        )
        .in('assigned_profile_id', teamIds)
      if (error) throw error
      return (data ?? []) as VehicleRow[]
    },
  })

  if (!allowed || teamIds.length === 0) return null

  const stressed =
    (q.data ?? []).filter((v) => {
      const odo = v.last_odometer_km != null ? Number(v.last_odometer_km) : null
      const svc = v.last_service_km != null ? Number(v.last_service_km) : null
      const delta = odo != null && svc != null ? odo - svc : null
      return delta != null && delta > SERVICE_WARN_KM
    }) ?? []

  if (stressed.length === 0) return null

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-xl border border-amber-500/45 bg-amber-500/[0.12] px-4 py-3 text-sm text-amber-950 dark:text-amber-50',
        className,
      )}
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
      <div className="min-w-0 space-y-2">
        <p className="font-semibold">Roster service warnings (over {SERVICE_WARN_KM.toLocaleString()} km since service)</p>
        <ul className="text-xs space-y-1.5 opacity-95 leading-relaxed list-disc pl-4">
          {stressed.map((v) => {
            const odo = Number(v.last_odometer_km)
            const svc = Number(v.last_service_km)
            const delta = odo - svc
            const who = v.rep?.full_name?.trim() || 'Assigned rep'
            return (
              <li key={v.id}>
                <span className="font-medium">{v.label}</span> · {who} — odometer {odo.toLocaleString()} km, last service{' '}
                {svc.toLocaleString()} km ({delta.toLocaleString()} km).
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
