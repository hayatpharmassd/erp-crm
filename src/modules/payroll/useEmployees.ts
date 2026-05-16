import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

export type Employee = Database['public']['Tables']['employees']['Row']

export interface EmployeesParams {
  page?: number
  pageSize?: number
}

export function useEmployees({ page = 0, pageSize = 25 }: EmployeesParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.employees.all(), page, pageSize],
    queryFn: async (): Promise<{ data: Employee[]; total: number }> => {
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await supabase
        .from('employees')
        .select('*', { count: 'exact' })
        .is('deleted_at', null)
        .order('full_name')
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
