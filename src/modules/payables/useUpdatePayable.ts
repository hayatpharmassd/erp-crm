import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

type PayableUpdate = Database['public']['Tables']['payables']['Update']

export function useUpdatePayable() {
  return useMutation({
    mutationFn: async ({ id, ...update }: PayableUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('payables')
        .update(update)
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.payables.all() })
      queryClient.invalidateQueries({ queryKey: ['employee_savings_overview'] })
      toast.success('Payable updated.')
    },
  })
}
