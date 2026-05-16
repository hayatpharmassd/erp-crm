import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { DailyCollection } from '../../types'

export interface DailyCollectionsParams {
  page?: number
  pageSize?: number
}

export function useDailyCollections({ page = 0, pageSize = 25 }: DailyCollectionsParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.dailyCollections.all(), page, pageSize],
    queryFn: async (): Promise<{ data: DailyCollection[]; total: number }> => {
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await supabase
        .from('daily_collections')
        .select('*', { count: 'exact' })
        .is('deleted_at', null)
        .order('date', { ascending: false })
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
