import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Employee } from '../payroll/useEmployees'

/** First active staff row linked to this login (MR / SR / etc.). */
export function useMyEmployee(profileId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.hife.myEmployee(profileId ?? ''),
    enabled: !!profileId,
    queryFn: async (): Promise<Employee | null> => {
      const { data, error } = await supabase
        .from('employees')
        .select('*')
        .eq('profile_id', profileId!)
        .is('deleted_at', null)
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return (data as Employee) ?? null
    },
  })
}
