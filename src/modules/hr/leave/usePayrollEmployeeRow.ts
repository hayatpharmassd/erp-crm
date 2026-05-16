import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../../lib/supabase'
import type { Tables } from '../../../types/database'

type EmpRow = Pick<
  Tables<'employees'>,
  | 'id'
  | 'full_name'
  | 'department'
  | 'remaining_leave_days'
  | 'total_leave_days'
  | 'profile_id'
  | 'currency'
  | 'salary_usd'
  | 'salary_ssp'
  | 'base_salary'
  | 'commercial_onboarding_start_date'
  | 'commercial_onboarding_completed_at'
>

/** Linked payroll row for the signed-in profile (CRM / HR self-service). */
export function usePayrollEmployeeRow(profileId: string | undefined) {
  return useQuery({
    queryKey: ['employees', 'by_profile_leave', profileId ?? ''],
    enabled: !!profileId,
    queryFn: async (): Promise<EmpRow | null> => {
      const { data, error } = await supabase
        .from('employees')
        .select(
          'id, full_name, department, remaining_leave_days, total_leave_days, profile_id, currency, salary_usd, salary_ssp, base_salary, commercial_onboarding_start_date, commercial_onboarding_completed_at',
        )
        .eq('profile_id', profileId!)
        .is('deleted_at', null)
        .maybeSingle()
      if (error) throw error
      return data as EmpRow | null
    },
  })
}
