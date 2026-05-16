import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'

export interface PayableInput {
  date: string
  vendor_name: string
  description?: string
  amount_usd: number
  amount_ssp: number
  due_date?: string
  account_id?: string
  payable_kind?: 'supplier' | 'trust_depositor' | 'employee_savings'
  employee_id?: string | null
  linked_profile_id?: string | null
}

export function useAddPayable() {
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (input: PayableInput) => {
      const { data, error } = await supabase
        .from('payables')
        .insert({
          ...input,
          outstanding_usd: input.amount_usd,
          status: 'pending',
          created_by: user?.id ?? null,
          description: input.description ?? null,
          due_date: input.due_date ?? null,
          account_id: input.account_id ?? null,
          payable_kind: input.payable_kind ?? 'supplier',
          employee_id: input.employee_id ?? null,
          linked_profile_id: input.linked_profile_id ?? null,
        })
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.payables.all() })
      queryClient.invalidateQueries({ queryKey: ['employee_savings_overview'] })
      toast.success('Payable added.')
    },
  })
}
