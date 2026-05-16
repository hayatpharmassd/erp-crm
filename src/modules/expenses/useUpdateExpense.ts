import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

type ExpenseUpdate = Database['public']['Tables']['expenses']['Update']

export function useUpdateExpense() {
  return useMutation({
    mutationFn: async ({ id, ...update }: ExpenseUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('expenses').update(update).eq('id', id).select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      toast.success('Expense updated.')
    },
  })
}
