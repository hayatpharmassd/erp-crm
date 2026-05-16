import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { AccountInsert } from '../../types'

export function useAddAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (payload: AccountInsert) => {
      const { data, error } = await supabase.from('accounts').insert(payload).select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      toast.success('Account added.')
    },
  })
}
