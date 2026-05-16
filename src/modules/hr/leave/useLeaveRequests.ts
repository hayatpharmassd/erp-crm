import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../../lib/supabase'
import { queryKeys } from '../../../lib/queryKeys'
import type { Tables } from '../../../types/database'

export type LeaveRequestRow = Tables<'leave_requests'>

export type LeaveWithEmployee = LeaveRequestRow & {
  employees: Pick<Tables<'employees'>, 'full_name' | 'department'> | null
}

export function useMyLeaveRequests(employeeId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.leaveRequests.mine(employeeId ?? ''),
    enabled: !!employeeId,
    queryFn: async (): Promise<LeaveRequestRow[]> => {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('*')
        .eq('employee_id', employeeId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as LeaveRequestRow[]
    },
  })
}

export function useOrganizationLeaveMonth(year: number, month: number /* 1–12 */, enabled: boolean) {
  const ymKey = `${year}-${String(month).padStart(2, '0')}`
  return useQuery({
    queryKey: queryKeys.leaveRequests.orgMonth(year, month),
    enabled,
    queryFn: async (): Promise<LeaveWithEmployee[]> => {
      const first = `${ymKey}-01`
      const lastDay = new Date(year, month, 0).getDate()
      const last = `${ymKey}-${String(lastDay).padStart(2, '0')}`

      const { data, error } = await supabase
        .from('leave_requests')
        .select('*, employees(full_name, department)')
        .in('status', ['pending', 'approved'])
        .lte('start_date', last)
        .gte('end_date', first)

      if (error) throw error
      return (data ?? []) as LeaveWithEmployee[]
    },
  })
}

export function usePendingLeaveRequests(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.leaveRequests.pending(),
    enabled,
    queryFn: async (): Promise<LeaveWithEmployee[]> => {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('*, employees(full_name, department)')
        .eq('status', 'pending')
        .order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as LeaveWithEmployee[]
    },
  })
}

export function useLeaveDepartmentCoverage(leaveRequestId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.leaveRequests.coverage(leaveRequestId ?? ''),
    enabled: enabled && !!leaveRequestId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('leave_request_department_coverage', {
        p_leave_request_id: leaveRequestId!,
      })
      if (error) throw error
      return data as {
        approved_peers_overlapping?: number
        department?: unknown
        error?: string
        scoped_to?: string
      }
    },
  })
}
