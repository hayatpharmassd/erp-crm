import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { AppRole } from '@/types'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'

/** Active Med/Sales reps visible to the current manager (or all such reps for admin/CEO). */
export function useManagerTeamRepIds(profileId: string | undefined, effectiveRole: AppRole | null) {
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
