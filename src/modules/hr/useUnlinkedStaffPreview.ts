import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'

export type UnlinkedStaffRow = { id: string; full_name: string; position: string | null; email: string | null }

export function useUnlinkedStaffPreview(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.hr.unlinkedStaffPreview(),
    enabled,
    queryFn: async (): Promise<UnlinkedStaffRow[]> => {
      const { data, error } = await supabase
        .from('employees')
        .select('id, full_name, position, email')
        .is('deleted_at', null)
        .eq('is_active', true)
        .is('profile_id', null)
        .order('full_name')
        .limit(12)
      if (error) throw error
      return (data ?? []) as UnlinkedStaffRow[]
    },
  })
}
