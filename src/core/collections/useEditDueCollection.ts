import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { currentMonthLabel } from '../../lib/utils'
import { writeAuditLog } from '../../lib/auditLog'
import { useAuth } from '../../hooks/useAuth'
import { invalidateCollectionQueries } from './invalidateCollectionQueries'
import { softDeleteCollection } from './softDeleteCollection'
import type { DueCollection } from '../../types'

export interface DueCollectionEditInput {
  id: string
  date: string
  customer_name: string
  customer_id?: string | null
  amount_usd: number
  amount_ssp: number
  collection_type?: string | null
  notes?: string | null
}

export function useEditDueCollection(original: DueCollection) {
  const { user } = useAuth()

  return useMutation({
    mutationFn: async (input: DueCollectionEditInput) => {
      const { error } = await supabase
        .from('due_collections')
        .update({
          date:            input.date,
          customer_name:   input.customer_name,
          customer_id:     input.customer_id ?? null,
          amount_usd:      input.amount_usd,
          amount_ssp:      input.amount_ssp,
          collection_type: input.collection_type ?? null,
          notes:           input.notes ?? null,
        })
        .eq('id', input.id)
      if (error) throw error

      await writeAuditLog(
        'due_collections',
        input.id,
        'UPDATE',
        original as unknown as Record<string, unknown>,
        { ...input } as Record<string, unknown>,
        user?.id ?? null,
      )
    },
    onSuccess: () => {
      invalidateCollectionQueries()
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.summary(currentMonthLabel()) })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      toast.success('Due collection updated.')
    },
  })
}

export function useDeleteDueCollection() {
  const { user } = useAuth()

  return useMutation({
    mutationFn: async (row: DueCollection) => {
      await softDeleteCollection('due_collections', row.id)

      await writeAuditLog(
        'due_collections',
        row.id,
        'DELETE',
        row as unknown as Record<string, unknown>,
        null,
        user?.id ?? null,
      )
    },
    onSuccess: () => {
      invalidateCollectionQueries()
      toast.success('Due collection removed.')
    },
  })
}
