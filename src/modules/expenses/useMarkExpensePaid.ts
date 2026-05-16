import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'
import type { Expense } from './useExpenses'

export function useMarkExpensePaid() {
  const { user } = useAuth()

  return useMutation({
    mutationFn: async ({ expense, paymentAccountId }: { expense: Expense; paymentAccountId: string }) => {
      if (expense.entry_kind !== 'claim' || expense.status !== 'approved') {
        throw new Error('Only approved staff claims can be marked paid.')
      }
      if (!paymentAccountId) {
        throw new Error('Payment account is required.')
      }
      const { error } = await supabase.rpc('mark_expense_claim_paid', {
        p_expense_id:          expense.id,
        p_payment_account_id:  paymentAccountId,
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      toast.success('Claim marked paid and cashbook updated.')
    },
  })
}
