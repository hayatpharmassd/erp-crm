import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { BankJournalRow } from '../../types'
import { monthStart, monthEnd } from '../../lib/utils'

export function useBankJournal(month: string) {
  return useQuery({
    queryKey: queryKeys.reports.bankJournal(month),
    queryFn: async (): Promise<BankJournalRow[]> => {
      const { data, error } = await supabase
        .from('v_bank_journal')
        .select('*')
        .gte('transaction_date', monthStart(month))
        .lte('transaction_date', monthEnd(month))
        .order('transaction_date', { ascending: true })
      if (error) throw error
      return data ?? []
    },
    enabled: !!month,
  })
}
