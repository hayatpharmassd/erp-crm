import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { PlDetailRow } from '../../types'

export function usePLDetail(month: string) {
  return useQuery({
    queryKey: queryKeys.reports.plDetail(month),
    queryFn: async (): Promise<PlDetailRow[]> => {
      const { data, error } = await supabase
        .from('v_pl_detail')
        .select('*')
        .eq('month', month)
        .order('account_type')
        .order('account_name')
      if (error) throw error
      return data ?? []
    },
    enabled: !!month,
  })
}
