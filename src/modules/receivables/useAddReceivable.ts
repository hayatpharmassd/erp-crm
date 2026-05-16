import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'

export interface ReceivableInput {
  date: string
  customer_name: string
  description?: string
  amount_usd: number
  amount_ssp: number
  due_date?: string
  account_id?: string
}

export function useAddReceivable() {
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (input: ReceivableInput) => {
      const { data, error } = await supabase
        .from('receivables')
        .insert({
          ...input,
          outstanding_usd: input.amount_usd,
          status: 'pending',
          created_by: user?.id ?? null,
          description: input.description ?? null,
          due_date: input.due_date ?? null,
          account_id: input.account_id ?? null,
        })
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.receivables.all() })
      toast.success('Receivable added.')
    },
  })
}
