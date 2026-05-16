import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

export type Payable = Database['public']['Tables']['payables']['Row']

export interface PayablesParams {
  page?: number
  pageSize?: number
  search?: string
}

export function usePayables({ page = 0, pageSize = 25, search = '' }: PayablesParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.payables.all(), page, pageSize, search],
    queryFn: async (): Promise<{ data: Payable[]; total: number }> => {
      let query = supabase.from('payables').select('*', { count: 'exact' }).is('deleted_at', null)
      if (search) query = query.or(`vendor_name.ilike.%${search}%,description.ilike.%${search}%`)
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
