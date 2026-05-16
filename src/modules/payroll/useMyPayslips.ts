import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'
import type { PayrollRunItemWithEmployee } from './usePayrollRunItems'
import type { PayrollRun } from './usePayrollRuns'

export interface MyPayslipRow {
  item: PayrollRunItemWithEmployee
  run: Pick<PayrollRun, 'id' | 'month_label' | 'created_at' | 'status'>
}

export function useMyPayslips() {
  const { user } = useAuth()

  return useQuery({
    queryKey: [...queryKeys.payrollRuns.all(), 'my-payslips', user?.id],
    enabled: !!user?.id,
    queryFn: async (): Promise<MyPayslipRow[]> => {
      const { data: items, error } = await supabase
        .from('payroll_run_items')
        .select(`
          *,
          employee:employees(full_name, position, department, tax_percentage, other_deductions_label),
          payroll_run:payroll_runs(id, month_label, created_at, status)
        `)
        .order('created_at', { ascending: false })
        .limit(48)

      if (error) throw error

      return (items ?? [])
        .filter((row) => row.payroll_run)
        .map((row) => {
          const { payroll_run, employee, ...item } = row as typeof row & {
            payroll_run: Pick<PayrollRun, 'id' | 'month_label' | 'created_at' | 'status'>
            employee: PayrollRunItemWithEmployee['employee']
          }
          return {
            item: { ...item, employee } as PayrollRunItemWithEmployee,
            run: payroll_run,
          }
        })
    },
  })
}
