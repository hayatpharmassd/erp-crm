import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canEditWeeklyManagerSummary } from '@/modules/hife/field/salesManagerAccess'
import { jubaTodayISO } from '@/modules/hife/dailyFlow/jubaDate'
import { addCalendarDaysISO } from '@/modules/hife/reporting/jubaWeek'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'

function WeeklySummaryEditor({
  periodEnd,
  managerProfileId,
  initialNotes,
  initialMarketIntel,
  serverUpdatedAt,
}: {
  periodEnd: string
  managerProfileId: string
  initialNotes: string
  initialMarketIntel: string
  serverUpdatedAt: string | null
}) {
  const qc = useQueryClient()
  const [notes, setNotes] = useState(initialNotes)
  const [marketIntel, setMarketIntel] = useState(initialMarketIntel)

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = notes.trim()
      if (body.length < 12) throw new Error('Coaching narrative needs depth (12+ characters).')

      const { error } = await supabase.from('crm_weekly_manager_summaries').upsert(
        {
          period_end_date: periodEnd,
          manager_profile_id: managerProfileId,
          coaching_notes: body,
          market_intelligence_notes: marketIntel.trim(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'period_end_date,manager_profile_id' },
      )
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Weekly summary saved (coaching + market intelligence).')
      void qc.invalidateQueries({ queryKey: ['crm_weekly_manager_summaries'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="space-y-3">
        <Label className="text-foreground">Coaching narrative for HQ</Label>
        <Textarea
          rows={8}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Team highlights, discipline themes, reps needing Senior PM attention, territory disputes resolved…"
          className="text-sm min-h-[180px] dark:bg-black/35 dark:border-white/10 dark:text-white"
        />
      </div>

      <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4 space-y-3 ring-1 ring-primary/10 dark:border-violet-500/25 dark:bg-violet-950/20 dark:ring-violet-400/10">
        <div>
          <Label className="text-foreground dark:text-violet-100">Market intelligence</Label>
          <p className="text-[11px] text-muted-foreground mt-1 dark:text-violet-200/70">
            Competitor moves, pricing/promo shifts, and customer sentiment — distilled for the Senior PM and executive
            PDF.
          </p>
        </div>
        <Textarea
          rows={8}
          value={marketIntel}
          onChange={(e) => setMarketIntel(e.target.value)}
          placeholder="e.g. Competitor X launched promo on key SKU; pharmacists nervous about stock-outs on Y; wholesaler credit tightening…"
          className="text-sm min-h-[180px] dark:bg-black/40 dark:border-violet-500/20 dark:text-white"
        />
      </div>

      {serverUpdatedAt ? (
        <p className="text-[11px] text-muted-foreground">Last saved {new Date(serverUpdatedAt).toLocaleString()}</p>
      ) : null}
      <Button type="button" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
        {saveMutation.isPending ? 'Saving…' : 'Save weekly summary'}
      </Button>
    </div>
  )
}

export default function ManagerWeeklySummaryPage() {
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canEditWeeklyManagerSummary(effectiveRole)

  const [periodEnd, setPeriodEnd] = useState(() => jubaTodayISO())

  const existingQ = useQuery({
    queryKey: ['crm_weekly_manager_summaries', user?.id, periodEnd],
    enabled: !!user?.id && allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_weekly_manager_summaries')
        .select('*')
        .eq('period_end_date', periodEnd)
        .eq('manager_profile_id', user!.id)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const periodStart = addCalendarDaysISO(periodEnd, -6)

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
          eyebrow="Sales manager · Executive bridge"
          title="Weekly manager summary"
          subtitle="Coaching notes and market intelligence roll into the automated Executive PDF — aligned to the Friday review period_end date."
        >
          <Link to="/crm" className="text-xs font-medium text-primary hover:text-primary/80">
            ← CRM home
          </Link>

          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setPeriodEnd((d) => addCalendarDaysISO(d, -7))}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="text-xs sm:text-sm tabular-nums text-muted-foreground min-w-[200px] text-center">
                Period ends <span className="text-foreground font-medium">{periodEnd}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setPeriodEnd((d) => addCalendarDaysISO(d, 7))}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="text-primary text-xs"
                onClick={() => setPeriodEnd(jubaTodayISO())}
              >
                This week
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Window <span>{periodStart}</span> →{' '}
              <span>{periodEnd}</span>
            </p>
          </div>

          {existingQ.isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner size="md" />
            </div>
          ) : (
            <WeeklySummaryEditor
              key={`${periodEnd}:${existingQ.data?.updated_at ?? 'new'}`}
              periodEnd={periodEnd}
              managerProfileId={user.id}
              initialNotes={existingQ.data?.coaching_notes ?? ''}
              initialMarketIntel={existingQ.data?.market_intelligence_notes ?? ''}
              serverUpdatedAt={existingQ.data?.updated_at ?? null}
            />
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
