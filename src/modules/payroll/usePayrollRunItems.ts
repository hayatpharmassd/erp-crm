import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'

export interface PayrollRunItemWithEmployee {
  id: string
  payroll_run_id: string
  employee_id: string
  currency: string
  salary_usd: number
  salary_ssp: number
  bonus_year_end: number
  bonus_sales_target: number
  bonus_sales_target_crm_commitment_id: string | null
  bonus_employee_of_month: number
  end_of_service_payment: number
  gross_pay_usd: number
  gross_pay_ssp: number
  tax_deduction: number
  other_deduction: number
  deductions: number
  net_pay_usd: number
  net_pay_ssp: number
  payment_method: string
  notes: string | null
  created_at: string
  employee: {
    full_name: string
    position: string | null
    department: string | null
    tax_percentage: number
    other_deductions_label: string
  } | null
}

export function usePayrollRunItems(runId: string | null) {
  return useQuery({
    queryKey: queryKeys.payrollRunItems.byRun(runId ?? ''),
    enabled: !!runId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('payroll_run_items')
        .select(`
          *,
          employee:employees(full_name, position, department, tax_percentage, other_deductions_label)
        `)
        .eq('payroll_run_id', runId!)
        .order('created_at')
      if (error) throw error
      return (data ?? []) as PayrollRunItemWithEmployee[]
    },
  })
}
