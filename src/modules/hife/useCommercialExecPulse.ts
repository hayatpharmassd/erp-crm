import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'

/** Org-wide HIFE counters for admin/CEO dashboards (RLS permitting). */
export function useCommercialExecPulse(enabled: boolean) {
  return useQuery({
    queryKey: ['commercial_exec_pulse'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const [clinics, pharmacies, openCommitments, seeding] = await Promise.all([
        supabase
          .from('customers')
          .select('id', { count: 'exact', head: true })
          .eq('customer_type', 'clinic')
          .is('deleted_at', null),
        supabase
          .from('customers')
          .select('id', { count: 'exact', head: true })
          .eq('customer_type', 'pharmacy')
          .is('deleted_at', null),
        supabase.from('crm_commitments').select('id', { count: 'exact', head: true }).eq('status', 'open'),
        supabase
          .from('crm_pharmacy_ugc_tracking')
          .select('id', { count: 'exact', head: true })
          .neq('status', 'ugc_collected'),
      ])
      if (clinics.error) throw clinics.error
      if (pharmacies.error) throw pharmacies.error
      if (openCommitments.error) throw openCommitments.error
      if (seeding.error) throw seeding.error
      const scores = await supabase
        .from('profiles')
        .select('rep_performance_score, territory_health_score')
        .in('app_role', ['sales_representative', 'marketing_representative'])

      if (scores.error) throw scores.error

      const scoredRows =
        scores.data?.filter(
          (r) => r.rep_performance_score != null || r.territory_health_score != null,
        ) ?? []

      let avgRep: number | null = null
      let avgTerritory: number | null = null
      if (scoredRows.length > 0) {
        const repVals = scoredRows
          .map((r) => Number(r.rep_performance_score))
          .filter((x) => Number.isFinite(x))
        const terrVals = scoredRows
          .map((r) => Number(r.territory_health_score))
          .filter((x) => Number.isFinite(x))
        if (repVals.length > 0) avgRep = repVals.reduce((a, b) => a + b, 0) / repVals.length
        if (terrVals.length > 0)
          avgTerritory = terrVals.reduce((a, b) => a + b, 0) / terrVals.length
      }

      return {
        clinicCount: clinics.count ?? 0,
        pharmacyCount: pharmacies.count ?? 0,
        openCommitments: openCommitments.count ?? 0,
        seedingPipeline: seeding.count ?? 0,
        avgRepPerformanceScore: avgRep,
        avgTerritoryHealthScore: avgTerritory,
        scoredFieldRepCount: scoredRows.length,
      }
    },
  })
}
