import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

/** Mirrors server trust_score rules for UX hints (instant EWA cap). */
export function useEwaTrustPreview(employeeId: string | undefined) {
  return useQuery({
    queryKey: ['ewa_trust_preview', employeeId ?? ''],
    enabled: !!employeeId,
    queryFn: async () => {
      const [{ data: phaseRaw, error: phErr }, { data: cards, error: cErr }, { data: views, error: vErr }] =
        await Promise.all([
          supabase.rpc('commercial_onboarding_phase_for_employee', { p_employee_id: employeeId! }),
          supabase.from('crm_product_battlecards').select('id').not('training_video_url', 'is', null),
          supabase.from('employee_video_views').select('battlecard_id, completed_at').eq('employee_id', employeeId!),
        ])
      if (phErr) throw phErr
      if (cErr) throw cErr
      if (vErr) throw vErr
      const phase = typeof phaseRaw === 'number' ? phaseRaw : null
      const total = cards?.length ?? 0
      const completed = new Set((views ?? []).filter((x) => x.completed_at != null).map((x) => x.battlecard_id)).size
      const trustScore =
        phase != null && phase >= 2 && total > 0 && completed >= total
          ? 100
          : total > 0
            ? Math.min(99, Math.floor((completed / total) * 100))
            : 0
      const qualifiesInstant = trustScore === 100 && phase != null && phase >= 2 && total > 0
      return { phase, totalVideos: total, completedVideos: completed, trustScore, qualifiesInstant }
    },
  })
}
