import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { DueCollection } from '../../types'

export interface DueCollectionsParams {
  page?: number
  pageSize?: number
}

export function useDueCollections({ page = 0, pageSize = 25 }: DueCollectionsParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.dueCollections.all(), page, pageSize],
    queryFn: async (): Promise<{ data: DueCollection[]; total: number }> => {
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await supabase
        .from('due_collections')
        .select('*', { count: 'exact' })
        .is('deleted_at', null)
        .order('date', { ascending: false })
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
