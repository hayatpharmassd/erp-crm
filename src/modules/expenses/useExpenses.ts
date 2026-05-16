import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

export type Expense = Database['public']['Tables']['expenses']['Row']

export interface ExpensesParams {
  page?: number
  pageSize?: number
  search?: string
}

export function useExpenses({ page = 0, pageSize = 25, search = '' }: ExpensesParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.expenses.all(), page, pageSize, search],
    queryFn: async (): Promise<{ data: Expense[]; total: number }> => {
      let query = supabase.from('expenses').select('*', { count: 'exact' }).is('deleted_at', null)
      if (search) query = query.or(`description.ilike.%${search}%,category.ilike.%${search}%`)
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
