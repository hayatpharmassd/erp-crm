import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

export type Receivable = Database['public']['Tables']['receivables']['Row']

export interface ReceivablesParams {
  page?: number
  pageSize?: number
  search?: string
}

export function useReceivables({ page = 0, pageSize = 25, search = '' }: ReceivablesParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.receivables.all(), page, pageSize, search],
    queryFn: async (): Promise<{ data: Receivable[]; total: number }> => {
      let query = supabase.from('receivables').select('*', { count: 'exact' }).is('deleted_at', null)
      if (search) query = query.or(`customer_name.ilike.%${search}%,description.ilike.%${search}%`)
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await query
        .order('date', { ascending: false })
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
