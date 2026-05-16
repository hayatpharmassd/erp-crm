import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

export interface ConfirmCustodyInput {
  submission_id: string
  confirmed_by_id: string
  actual_usd: number
  actual_ssp: number
  discrepancy_note?: string | null
  to_profile_id: string
}

export function useConfirmCustody() {
  return useMutation({
    mutationFn: async (input: ConfirmCustodyInput) => {
      const { error } = await supabase.rpc('confirm_custody', {
        submission_id:       input.submission_id,
        confirmed_by_id:     input.confirmed_by_id,
        actual_usd:          input.actual_usd,
        actual_ssp:          input.actual_ssp,
        p_discrepancy_note:  input.discrepancy_note ?? null,
      } as never)
      if (error) throw error
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(vars.to_profile_id) })
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.submissions() })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_ssp') })
      toast.success('Custody submission confirmed.')
    },
  })
}
