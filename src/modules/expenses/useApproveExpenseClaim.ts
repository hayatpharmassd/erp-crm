import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

export function useApproveExpenseClaim() {
  return useMutation({
    mutationFn: async ({
      expenseId,
      debitAccountId,
    }: {
      expenseId: string
      debitAccountId: string
    }) => {
      const { error } = await supabase.rpc('approve_expense_claim', {
        p_expense_id: expenseId,
        p_debit_account_id: debitAccountId,
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      queryClient.invalidateQueries({ queryKey: ['pending_expenses_admin'] })
      queryClient.invalidateQueries({ queryKey: ['pending_expenses_accountant'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      toast.success('Expense claim approved.')
    },
  })
}
