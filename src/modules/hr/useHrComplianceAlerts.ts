import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Enums } from '../../types/database'

export type ComplianceDocAlert = {
  id: string
  employee_id: string
  employee_full_name: string | null
  document_type: Enums<'document_vault_type'>
  expiry_date: string
  /** Negative if already expired */
  daysUntil: number
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10)
}

function addDaysIso(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(fromIso + 'T12:00:00').getTime()
  const b = new Date(toIso + 'T12:00:00').getTime()
  return Math.round((b - a) / 86400000)
}

/** HR-visible rows: documents expiring within 30 days or already expired (last 365 days shown). */
export function useHrComplianceAlerts(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.hr.complianceVaultExpiring(),
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<ComplianceDocAlert[]> => {
      const today = isoToday()
      const horizon = addDaysIso(30)
      const floor = addDaysIso(-365)

      const { data, error } = await supabase
        .from('document_vault')
        .select('id, document_type, expiry_date, employee_id, employees(full_name)')
        .not('expiry_date', 'is', null)
        .lte('expiry_date', horizon)
        .gte('expiry_date', floor)
        .order('expiry_date', { ascending: true })

      if (error) throw error

      return (data ?? []).map((row) => {
        const exp = row.expiry_date as string
        const emp = row.employees as { full_name: string | null } | null
        return {
          id: row.id,
          employee_id: row.employee_id,
          employee_full_name: emp?.full_name ?? null,
          document_type: row.document_type as Enums<'document_vault_type'>,
          expiry_date: exp,
          daysUntil: daysBetween(today, exp),
        }
      })
    },
  })
}
