import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { writeAuditLog } from '../../lib/auditLog'
import { useAuth } from '../../hooks/useAuth'
import { invalidateCollectionQueries } from './invalidateCollectionQueries'
import { softDeleteCollection } from './softDeleteCollection'
import type { DailyCollection } from '../../types'

export interface DailyCollectionEditInput {
  id: string
  date: string
  net_sales_usd: number
  submitted_usd: number
  submitted_ssp: number
  rate_used: number
  ssp_equivalent: number
  notes?: string | null
}

export function useEditDailyCollection(original: DailyCollection) {
  const { user } = useAuth()

  return useMutation({
    mutationFn: async (input: DailyCollectionEditInput) => {
      const { error } = await supabase
        .from('daily_collections')
        .update({
          date:           input.date,
          net_sales_usd:  input.net_sales_usd,
          submitted_usd:  input.submitted_usd,
          submitted_ssp:  input.submitted_ssp,
          rate_used:      input.rate_used,
          ssp_equivalent: input.ssp_equivalent,
          notes:          input.notes ?? null,
        })
        .eq('id', input.id)
      if (error) throw error

      await writeAuditLog(
        'daily_collections',
        input.id,
        'UPDATE',
        original as unknown as Record<string, unknown>,
        { ...input } as Record<string, unknown>,
        user?.id ?? null,
      )
    },
    onSuccess: () => {
      invalidateCollectionQueries()
      toast.success('Daily collection updated.')
    },
  })
}

export function useDeleteDailyCollection() {
  const { user } = useAuth()

  return useMutation({
    mutationFn: async (row: DailyCollection) => {
      await softDeleteCollection('daily_collections', row.id)

      await writeAuditLog(
        'daily_collections',
        row.id,
        'DELETE',
        row as unknown as Record<string, unknown>,
        null,
        user?.id ?? null,
      )
    },
    onSuccess: () => {
      invalidateCollectionQueries()
      toast.success('Daily collection removed.')
    },
  })
}
