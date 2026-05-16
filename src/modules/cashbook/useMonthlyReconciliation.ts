import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { MonthlyReconciliation } from '../../types'

export function useMonthlyReconciliation() {
  return useQuery({
    queryKey: queryKeys.cashbook.reconciliation(),
    queryFn: async (): Promise<MonthlyReconciliation[]> => {
      const { data, error } = await supabase
        .from('v_monthly_reconciliation')
        .select('*')
      if (error) throw error
      return data ?? []
    },
  })
}
