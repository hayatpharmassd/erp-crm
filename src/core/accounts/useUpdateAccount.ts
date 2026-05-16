import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import { withAudit } from '../../lib/audit'
import type { AccountUpdate } from '../../types'

export function useUpdateAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...update }: AccountUpdate & { id: string }) => {
      return withAudit(
        {
          action: 'UPDATE',
          module: 'FIN',
          tableName: 'accounts',
          recordId: id,
          resourceLabel: `Financial account update`,
          loadBefore: async () => {
            const { data, error } = await supabase
              .from('accounts')
              .select('*')
              .eq('id', id)
              .single()
            if (error) throw error
            return data as Record<string, unknown>
          },
        },
        async () => {
          const { data, error } = await supabase
            .from('accounts')
            .update(update)
            .eq('id', id)
            .select()
            .single()
          if (error) throw error
          return data
        },
      )
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      toast.success('Account updated.')
    },
  })
}
