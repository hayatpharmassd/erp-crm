import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Account } from '../../types'

export function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounts.all(),
    queryFn: async (): Promise<Account[]> => {
      const { data, error } = await supabase
        .from('accounts')
        .select('*')
        .order('type')
        .order('name')
      if (error) throw error
      return data ?? []
    },
  })
}
