import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { CashFlowRow } from '../../types'

export function useCashFlow(month: string) {
  return useQuery({
    queryKey: queryKeys.reports.cashFlow(month),
    queryFn: async (): Promise<CashFlowRow[]> => {
      const { data, error } = await supabase
        .from('v_cash_flow')
        .select('*')
        .eq('month', month)
      if (error) throw error
      return data ?? []
    },
    enabled: !!month,
  })
}
