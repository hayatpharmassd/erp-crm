import { useQuery } from '@tanstack/react-query'
import { GraduationCap } from 'lucide-react'
import { supabase } from '@/lib/supabase'

/** HQ battlecard clips assigned × clips marked complete by this employee (onboarding KPI). */
export default function OnboardingTrainingVideoProgress({ employeeId }: { employeeId: string }) {
  const q = useQuery({
    queryKey: ['employee_training_video_completion', employeeId],
    queryFn: async () => {
      const [{ data: cards, error: e1 }, { data: views, error: e2 }] = await Promise.all([
        supabase.from('crm_product_battlecards').select('id').not('training_video_url', 'is', null),
        supabase.from('employee_video_views').select('battlecard_id, completed_at').eq('employee_id', employeeId),
      ])
      if (e1) throw e1
      if (e2) throw e2
      const total = cards?.length ?? 0
      const completed = new Set(
        (views ?? []).filter((v) => v.completed_at != null).map((v) => v.battlecard_id),
      ).size
      const pct = total === 0 ? null : Math.min(100, Math.round((completed / total) * 100))
      return { total, completed, pct }
    },
  })

  if (q.isLoading) {
    return (
      <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[11px] text-zinc-400">
        Syncing training completion…
      </div>
    )
  }

  if (q.error) {
    return (
      <div className="rounded-lg border border-rose-500/25 bg-rose-950/20 px-3 py-2 text-[11px] text-rose-200">
        {(q.error as Error).message}
      </div>
    )
  }

  const { total, completed, pct } = q.data ?? { total: 0, completed: 0, pct: null }

  return (
    <div className="rounded-xl border border-sky-500/25 bg-black/20 px-4 py-3 space-y-2">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-sky-200/90">
        <GraduationCap className="w-4 h-4 shrink-0" aria-hidden />
        Training completion
      </div>
      {total === 0 ? (
        <p className="text-xs text-muted-foreground leading-relaxed">
          No HQ battlecard videos are published yet. When Commercial uploads refresher clips, progress will appear here.
        </p>
      ) : (
        <>
          <div className="flex justify-between text-xs text-foreground tabular-nums">
            <span>
              {completed} / {total} videos complete
            </span>
            <span className="font-semibold text-sky-700 dark:text-sky-300">{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden ring-1 ring-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-emerald-400 transition-[width] duration-500 ease-out"
              style={{ width: `${pct ?? 0}%` }}
            />
          </div>
          <p className="text-[10px] text-muted-foreground leading-relaxed">
            Finish each refresher from CRM battlecards or the doctor visit wizard — use <strong className="text-foreground">Mark complete</strong> when you&apos;ve watched the clip.
          </p>
        </>
      )}
    </div>
  )
}
