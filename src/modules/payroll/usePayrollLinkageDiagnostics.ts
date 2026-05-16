import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { PayrollLinkageStatus } from './payrollLinkageTypes'

export function usePayrollLinkageDiagnostics(profileId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.payroll.linkageStatus(profileId ?? ''),
    enabled: !!profileId,
    staleTime: 30_000,
    queryFn: async (): Promise<PayrollLinkageStatus> => {
      const { data, error } = await supabase.rpc('get_my_payroll_linkage_status')
      if (error) throw error
      return (data ?? { state: 'no_employee_row', hint: 'Could not read linkage status.' }) as PayrollLinkageStatus
    },
  })
}
