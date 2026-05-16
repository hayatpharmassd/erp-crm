import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { getErrorMessage } from '../../lib/utils'

export interface SubmitCustodyInput {
  from_id: string
  to_id: string
  amount_usd: number
  amount_ssp: number
  expected_usd: number
  expected_ssp: number
  notes?: string | null
}

export function useSubmitCustody() {
  return useMutation({
    mutationFn: async (input: SubmitCustodyInput) => {
      const { data, error } = await supabase.rpc('submit_custody', {
        from_id:      input.from_id,
        to_id:        input.to_id,
        amount_usd:   input.amount_usd,
        amount_ssp:   input.amount_ssp,
        expected_usd: input.expected_usd,
        expected_ssp: input.expected_ssp,
        p_notes:      input.notes ?? null,
      } as never)
      if (error) throw new Error(getErrorMessage(error))
      return data
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(vars.from_id) })
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.submissions() })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_ssp') })
      toast.success('Custody submitted.')
    },
  })
}
