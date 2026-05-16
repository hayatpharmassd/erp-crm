import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

type ReceivableUpdate = Database['public']['Tables']['receivables']['Update']

export function useUpdateReceivable() {
  return useMutation({
    mutationFn: async ({ id, ...update }: ReceivableUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('receivables')
        .update(update)
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.receivables.all() })
      toast.success('Receivable updated.')
    },
  })
}
