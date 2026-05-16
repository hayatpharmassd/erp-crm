import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { TrialBalanceRow } from '../../types'

export function useTrialBalance() {
  return useQuery({
    queryKey: queryKeys.reports.trialBalance(),
    queryFn: async (): Promise<TrialBalanceRow[]> => {
      const { data, error } = await supabase
        .from('v_trial_balance')
        .select('*')
      if (error) throw error
      return data ?? []
    },
  })
}
