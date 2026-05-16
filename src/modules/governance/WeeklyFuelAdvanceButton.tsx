import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { jubaWeekMondayISO } from '@/modules/hife/reporting/jubaWeek'
import { fuelIncludedInSalary } from '@/modules/governance/fuelPayout'

/** Weekly advance (Car USD 50 · Motorbike USD 15) after visit check (RPC). */
export default function WeeklyFuelAdvanceButton() {
  const qc = useQueryClient()
  const { profile } = useAuth()
  const uid = profile?.id
  const weekStart = jubaWeekMondayISO()

  const existingQ = useQuery({
    queryKey: ['fuel_advance_week', uid, weekStart],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fuel_advances')
        .select('id, amount_usd, status, rejection_reason')
        .eq('profile_id', uid!)
        .eq('week_start_date', weekStart)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const reqM = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('request_weekly_performance_fuel_advance', {
        p_week_start: weekStart,
      })
      if (error) throw error
      return data as { ok?: boolean; reason?: string; amount_usd?: number; visit_count?: number }
    },
    onSuccess: (d) => {
      if (d?.ok) {
        if ((d as { pending?: boolean }).pending) {
          toast.success(
            `Request submitted: USD ${d.amount_usd?.toFixed(2) ?? ''} (${d.visit_count ?? 0} visits). Awaiting sales manager approval.`,
          )
        } else {
          toast.success(
            `Weekly fuel advance approved: USD ${d.amount_usd?.toFixed(2) ?? ''} (${d.visit_count ?? 0} visits in window).`,
          )
        }
      } else {
        toast.error(d?.reason ?? 'Advance not available')
      }
      void qc.invalidateQueries({ queryKey: ['fuel_advance_week'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!uid) return null
  if (fuelIncludedInSalary(profile)) {
    return (
      <p className="text-[11px] text-muted-foreground rounded-md border border-dashed border-border px-2 py-1.5">
        Fuel is included in your salary — weekly performance fuel advance is not shown.
      </p>
    )
  }
  if (profile?.exclude_from_fuel_payout) {
    return (
      <p className="text-[11px] text-muted-foreground rounded-md border border-dashed border-border px-2 py-1.5">
        Weekly performance fuel payout is turned off for your profile (fixed package).
      </p>
    )
  }
  if (existingQ.data?.id) {
    const st = existingQ.data.status
    const amt = Number(existingQ.data.amount_usd).toFixed(2)
    if (st === 'pending') {
      return (
        <p className="text-[11px] text-amber-900 dark:text-amber-100 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-1.5">
          Weekly fuel USD {amt} submitted — <strong>awaiting manager approval</strong> before payout.
        </p>
      )
    }
    if (st === 'rejected') {
      const why = existingQ.data.rejection_reason?.trim()
      return (
        <div className="text-[11px] text-rose-900 dark:text-rose-100 rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-1.5 space-y-1">
          <p>
            This week&apos;s request was <strong>rejected</strong>
            {why ? `: ${why}` : '.'} Contact your manager if this was a mistake.
          </p>
        </div>
      )
    }
    return (
      <p className="text-[11px] text-emerald-800 dark:text-emerald-200 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5">
        This week&apos;s advance authorized (USD {amt}).
      </p>
    )
  }

  return (
    <div className="rounded-lg border border-border bg-card/60 p-2 space-y-1.5">
      <p className="text-[11px] font-medium text-foreground">Performance-linked fuel</p>
      <p className="text-[10px] text-muted-foreground leading-snug">
        Car USD 50 · Motorbike USD 15 per Juba week (set vehicle type under Users) if you logged ≥1 smart visit in
        the last 7 days. Your manager must approve before payout.
      </p>
      <Button type="button" size="sm" variant="secondary" disabled={reqM.isPending} onClick={() => reqM.mutate()}>
        {reqM.isPending ? 'Submitting…' : 'Request weekly advance'}
      </Button>
    </div>
  )
}
