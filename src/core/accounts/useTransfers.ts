import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Transfer } from '../../types'

export interface TransfersParams {
  page?: number
  pageSize?: number
}

export function useTransfers({ page = 0, pageSize = 25 }: TransfersParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.transfers.all(), page, pageSize],
    queryFn: async (): Promise<{ data: Transfer[]; total: number }> => {
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await supabase
        .from('transfers')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
