import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'

export type LatestPayrollRun = {
  id: string
  month_label: string
  status: string
  total_amount_usd: number | null
  total_amount_ssp: number | null
  created_at: string
} | null

export interface HrWorkspacePulse {
  activeStaff: number
  inactiveStaff: number
  unlinkedLogins: number
  pendingClaims: number
  latestPayrollRun: LatestPayrollRun
}

async function pulseQuery(): Promise<HrWorkspacePulse> {
  const [
    activeRes,
    inactiveRes,
    unlinkedRes,
    claimsRes,
    runRes,
  ] = await Promise.all([
    supabase
      .from('employees')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('is_active', true),
    supabase
      .from('employees')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('is_active', false),
    supabase
      .from('employees')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .eq('is_active', true)
      .is('profile_id', null),
    supabase
      .from('expenses')
      .select('id', { count: 'exact', head: true })
      .eq('entry_kind', 'claim')
      .eq('status', 'pending_approval'),
    supabase
      .from('payroll_runs')
      .select('id, month_label, status, total_amount_usd, total_amount_ssp, created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const firstErr =
    activeRes.error ||
    inactiveRes.error ||
    unlinkedRes.error ||
    claimsRes.error ||
    runRes.error
  if (firstErr) throw firstErr

  return {
    activeStaff: activeRes.count ?? 0,
    inactiveStaff: inactiveRes.count ?? 0,
    unlinkedLogins: unlinkedRes.count ?? 0,
    pendingClaims: claimsRes.count ?? 0,
    latestPayrollRun: runRes.data ?? null,
  }
}

/** Counts & latest payroll for HR / exec workspace (respects RLS). */
export function useHrWorkspacePulse(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.hr.workspacePulse(),
    enabled,
    staleTime: 45_000,
    queryFn: pulseQuery,
  })
}
