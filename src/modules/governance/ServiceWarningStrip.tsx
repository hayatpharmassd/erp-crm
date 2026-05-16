import { useQuery } from '@tanstack/react-query'
import { AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

const SERVICE_WARN_KM = 4500

type Props = {
  profileId: string | undefined
  className?: string
  /** Dark dashboard strip vs default card */
  variant?: 'default' | 'dark'
}

/**
 * Persistent service warning when assigned vehicle odometer − last service &gt; 4,500 km.
 */
export default function ServiceWarningStrip({ profileId, className, variant = 'default' }: Props) {
  const q = useQuery({
    queryKey: ['fleet_service_warn_strip', profileId],
    enabled: !!profileId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_vehicles')
        .select('id, label, last_odometer_km, last_service_km')
        .eq('assigned_profile_id', profileId!)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const odo = q.data?.last_odometer_km != null ? Number(q.data.last_odometer_km) : null
  const svc = q.data?.last_service_km != null ? Number(q.data.last_service_km) : null
  const delta = odo != null && svc != null ? odo - svc : null
  const show = delta != null && delta > SERVICE_WARN_KM

  if (!show || !q.data) return null

  const shell =
    variant === 'dark'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-50'
      : 'border-amber-500/45 bg-amber-500/[0.12] text-amber-950 dark:text-amber-50'

  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-xl border px-4 py-3 text-sm',
        shell,
        className,
      )}
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden />
      <div className="min-w-0 space-y-0.5">
        <p className="font-semibold">Service warning · {q.data.label}</p>
        <p className="text-xs opacity-90 leading-relaxed">
          Last odometer {odo!.toLocaleString()} km vs last service at {svc!.toLocaleString()} km (
          {(delta as number).toLocaleString()} km since service, over {SERVICE_WARN_KM.toLocaleString()} km threshold).
          Book maintenance and notify your manager.
        </p>
      </div>
    </div>
  )
}
