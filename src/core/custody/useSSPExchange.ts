import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

export interface SSPExchangeInput {
  ssp_amount: number
  exchange_rate: number
  usd_received: number
  daily_rate?: number | null
  forex_bureau?: string | null
  notes?: string | null
  date: string
  profile_id: string
}

export function useSSPExchange() {
  return useMutation({
    mutationFn: async (input: SSPExchangeInput) => {
      const { data, error } = await supabase.rpc('perform_ssp_exchange', {
        p_ssp_amount:    input.ssp_amount,
        p_exchange_rate: input.exchange_rate,
        p_usd_received:  input.usd_received,
        p_daily_rate:    input.daily_rate ?? null,
        p_forex_bureau:  input.forex_bureau ?? null,
        p_notes:         input.notes ?? null,
        p_date:          input.date,
      } as never)
      if (error) throw error
      return data
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(vars.profile_id) })
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_ssp') })
      queryClient.invalidateQueries({ queryKey: queryKeys.sspExchanges.all() })
      toast.success('SSP exchange recorded.')
    },
  })
}
