import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { useMyEmployee } from '@/modules/hife/useMyEmployee'
import { jubaTodayISO } from '@/modules/hife/dailyFlow/jubaDate'
import Spinner from '@/components/ui/Spinner'
import { Button } from '@/components/ui/button'

const FIELD_REP_ROLES = new Set(['sales_representative', 'marketing_representative'])

type Props = {
  children: React.ReactNode
}

/**
 * Blocks field-day visit surfaces until today’s odometer exists in `vehicle_logs`
 * (smart visits, legacy field visits, evening rollup).
 */
export default function FieldDayOdometerGate({ children }: Props) {
  const { profile } = useAuth()
  const uid = profile?.id
  const role = profile?.app_role
  const today = jubaTodayISO()
  const empQ = useMyEmployee(uid)

  const logQ = useQuery({
    queryKey: ['vehicle_log_today', uid, today],
    enabled: !!uid && !!role && FIELD_REP_ROLES.has(role),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vehicle_logs')
        .select('id, odometer_reading')
        .eq('profile_id', uid!)
        .eq('plan_date', today)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  if (!uid || !role || !FIELD_REP_ROLES.has(role)) {
    return <>{children}</>
  }

  if (empQ.isLoading || logQ.isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner size="md" />
      </div>
    )
  }

  if (!empQ.data) {
    return <>{children}</>
  }

  if (empQ.data.is_active !== true) {
    return <>{children}</>
  }

  if (logQ.data?.id && Number(logQ.data.odometer_reading) > 0) {
    return <>{children}</>
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-2xl border border-amber-500/35 bg-amber-500/5 p-6 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-500/15">
        <Lock className="h-6 w-6 text-amber-700 dark:text-amber-300" aria-hidden />
      </div>
      <h1 className="text-lg font-semibold tracking-tight">Odometer lock</h1>
      <p className="text-sm text-muted-foreground leading-relaxed">
        Log today&apos;s odometer in <strong>Morning setup</strong> on your dashboard before field visits, smart visits,
        or the evening rollup. Zero-drag fleet compliance starts with a daily mileage anchor.
      </p>
      <Button asChild>
        <Link to="/">Go to dashboard</Link>
      </Button>
    </div>
  )
}
