import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

export function normalizeEmailForPayrollMatch(e: string | null | undefined) {
  return (e ?? '').trim().toLowerCase()
}

export function sortProfilesByEmailMatch<T extends { email: string; full_name: string }>(
  profiles: readonly T[],
  matchEmail: string | null | undefined,
): T[] {
  if (!profiles.length) return [...profiles]
  const m = normalizeEmailForPayrollMatch(matchEmail)
  const sorted = [...profiles]
  if (!m) {
    sorted.sort((a, b) => a.full_name.localeCompare(b.full_name))
    return sorted
  }
  sorted.sort((a, b) => {
    const ae = normalizeEmailForPayrollMatch(a.email) === m ? 0 : 1
    const be = normalizeEmailForPayrollMatch(b.email) === m ? 0 : 1
    if (ae !== be) return ae - be
    return a.full_name.localeCompare(b.full_name)
  })
  return sorted
}

export type PayrollLinkProfileRow = Pick<
  Database['public']['Tables']['profiles']['Row'],
  'id' | 'full_name' | 'email' | 'app_role' | 'status'
>

export function useProfilesForPayrollLink(options: {
  excludeEmployeeId?: string
  enabled?: boolean
}) {
  const ex = options.excludeEmployeeId ?? 'none'
  return useQuery({
    queryKey: [...queryKeys.profiles.all(), 'payroll_link', ex] as const,
    enabled: options.enabled !== false,
    staleTime: 60_000,
    queryFn: async (): Promise<{
      profiles: PayrollLinkProfileRow[]
      takenProfileIds: Set<string>
    }> => {
      const [profilesRes, employeesRes] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, email, app_role, status')
          .eq('status', 'active')
          .order('full_name'),
        supabase
          .from('employees')
          .select('id, profile_id')
          .is('deleted_at', null)
          .not('profile_id', 'is', null),
      ])
      if (profilesRes.error) throw profilesRes.error
      if (employeesRes.error) throw employeesRes.error

      const taken = new Set<string>()
      for (const row of employeesRes.data ?? []) {
        if (row.profile_id && row.id !== options.excludeEmployeeId) {
          taken.add(row.profile_id)
        }
      }
      return {
        profiles: (profilesRes.data ?? []) as PayrollLinkProfileRow[],
        takenProfileIds: taken,
      }
    },
  })
}
