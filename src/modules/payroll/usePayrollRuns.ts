import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

export type PayrollRun = Database['public']['Tables']['payroll_runs']['Row']

export interface PayrollRunsParams {
  page?: number
  pageSize?: number
}

export function usePayrollRuns({ page = 0, pageSize = 25 }: PayrollRunsParams = {}) {
  return useQuery({
    queryKey: [...queryKeys.payrollRuns.all(), page, pageSize],
    queryFn: async (): Promise<{ data: PayrollRun[]; total: number }> => {
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await supabase
        .from('payroll_runs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
