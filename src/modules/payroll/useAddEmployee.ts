import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { Currency } from '../../types'

export interface EmployeeInput {
  full_name: string
  position?: string
  department?: string
  salary_usd: number
  salary_ssp: number
  currency: Currency
  hire_date?: string
  phone?: string
  email?: string
  tax_percentage?: number
  other_deductions?: number
  other_deductions_label?: string
  profile_id?: string | null
}

export function useAddEmployee() {
  return useMutation({
    mutationFn: async (input: EmployeeInput) => {
      const { data, error } = await supabase
        .from('employees')
        .insert({
          ...input, is_active: true,
          position: input.position ?? null, department: input.department ?? null,
          hire_date: input.hire_date ?? null, phone: input.phone ?? null, email: input.email ?? null,
          tax_percentage: input.tax_percentage ?? 0,
          other_deductions: input.other_deductions ?? 0,
          other_deductions_label: input.other_deductions_label ?? '',
          profile_id: input.profile_id ?? null,
        })
        .select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.hr.all() })
      queryClient.invalidateQueries({ queryKey: ['payroll', 'linkage_status'] })
      toast.success('Employee added.')
    },
  })
}
