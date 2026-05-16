import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'

export interface SalaryAdvanceRow {
  id: string
  employee_id: string
  source_account_id: string
  currency: 'USD' | 'SSP'
  amount: number
  outstanding_amount: number
  advance_date: string
  note: string | null
  status: string
  settled_by_run_id: string | null
  created_at: string
  employees: { full_name: string } | null
  accounts: { name: string } | null
}

export function useSalaryAdvances(status: 'outstanding' | 'all' = 'outstanding') {
  return useQuery({
    queryKey: [...queryKeys.salaryAdvances.all(), status],
    queryFn: async (): Promise<SalaryAdvanceRow[]> => {
      let q = supabase
        .from('employee_salary_advances')
        .select('*, employees(full_name), accounts(name)')
        .order('advance_date', { ascending: false })
        .order('created_at', { ascending: false })
      if (status === 'outstanding') {
        q = q.eq('status', 'outstanding')
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as unknown as SalaryAdvanceRow[]
    },
  })
}

export function useEmployeeAdvanceTotals(employeeIds: string[]) {
  return useQuery({
    queryKey: [...queryKeys.salaryAdvances.totals(), [...employeeIds].sort().join(',')],
    enabled: employeeIds.length > 0,
    queryFn: async (): Promise<Record<string, { usd: number; ssp: number }>> => {
      const { data, error } = await supabase
        .from('employee_salary_advances')
        .select('employee_id, currency, outstanding_amount')
        .eq('status', 'outstanding')
        .in('employee_id', employeeIds)
      if (error) throw error
      const out: Record<string, { usd: number; ssp: number }> = {}
      for (const row of data ?? []) {
        const id = row.employee_id as string
        if (!out[id]) out[id] = { usd: 0, ssp: 0 }
        if (row.currency === 'USD') out[id].usd += Number(row.outstanding_amount)
        if (row.currency === 'SSP') out[id].ssp += Number(row.outstanding_amount)
      }
      return out
    },
  })
}
