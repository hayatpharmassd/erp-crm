import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

export function useToggleEmployeeActive() {
  return useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { data, error } = await supabase.rpc('set_employee_active', {
        p_employee_id: id,
        p_is_active: is_active,
      })
      if (error) throw error
      const row = data as { is_active?: boolean; profile_suspended?: boolean } | null
      return { id, is_active: row?.is_active ?? is_active, profile_suspended: row?.profile_suspended ?? false }
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.hr.all() })
      queryClient.invalidateQueries({ queryKey: ['payroll', 'linkage_status'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      if (data.is_active) {
        toast.success('Employee activated.')
      } else {
        toast.success(
          data.profile_suspended
            ? 'Employee deactivated. Linked login suspended — CRM and accounting access revoked.'
            : 'Employee deactivated.',
        )
      }
    },
  })
}
