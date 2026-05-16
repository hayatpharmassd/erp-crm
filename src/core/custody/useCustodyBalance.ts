import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { CustodyBalance } from '../../types'

export function useCustodyBalance(profileId: string | undefined) {
  const query = useQuery({
    queryKey: profileId ? queryKeys.custody.balance(profileId) : ['custody', 'balance', '__none__'],
    enabled: !!profileId,
    queryFn: async (): Promise<CustodyBalance[]> => {
      const { data, error } = await supabase
        .from('custody_balances')
        .select('*')
        .eq('profile_id', profileId!)
      if (error) throw error
      return data ?? []
    },
  })

  const usd = query.data?.find((b) => b.currency === 'USD')?.balance ?? 0
  const ssp = query.data?.find((b) => b.currency === 'SSP')?.balance ?? 0

  return { usd, ssp, isLoading: query.isLoading }
}
