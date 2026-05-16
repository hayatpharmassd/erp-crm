import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'

export type PosCurrencyGuard = {
  sales_allowed: boolean
  locked_rate: number | null
  last_forex_updated_at: string | null
  lock_confirmed_at: string | null
  hours_since_forex_update: number
  needs_admin_confirm: boolean
  can_confirm_rate: boolean
}

export function usePosCurrencyGuard() {
  return useQuery({
    queryKey: queryKeys.commercial.posGuard(),
    queryFn: async (): Promise<PosCurrencyGuard> => {
      const { data, error } = await wholesaleDb.rpc('get_pos_currency_guard')
      if (error) throw error
      return data as PosCurrencyGuard
    },
    refetchInterval: 60_000,
  })
}

export function useConfirmPosDailyRate() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (rate: number) => {
      const { data, error } = await wholesaleDb.rpc('confirm_pos_daily_rate', {
        p_rate: rate,
        p_source_note: 'POS daily rate lock — admin confirmed',
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.commercial.posGuard() })
      qc.invalidateQueries({ queryKey: queryKeys.forex.today() })
      qc.invalidateQueries({ queryKey: queryKeys.forex.all() })
    },
  })
}
