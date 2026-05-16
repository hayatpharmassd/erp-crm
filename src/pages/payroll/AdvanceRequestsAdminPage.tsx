import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { WalletCards } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagePayrollStaff } from '@/modules/payroll/payrollStaffAccess'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage, cn } from '@/lib/utils'
import type { Tables } from '@/types/database'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

type AdvanceRow = Tables<'advance_requests'>
type EmpMini = Pick<Tables<'employees'>, 'id' | 'full_name' | 'currency'>

type RowWithEmp = AdvanceRow & { employees: EmpMini | null }

const STATUS_TAB = ['pending', 'approved', 'rejected', 'all'] as const

function fmtMoney(n: number, ccy: string) {
  return `${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${ccy}`
}

export default function AdvanceRequestsAdminPage() {
  const qc = useQueryClient()
  const { user, profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const allowed = canManagePayrollStaff(effectiveRole)
  const [tab, setTab] = useState<(typeof STATUS_TAB)[number]>('pending')

  const listQ = useQuery({
    queryKey: ['advance_requests_admin_all', tab],
    enabled: allowed,
    queryFn: async (): Promise<RowWithEmp[]> => {
      let q = supabase
        .from('advance_requests')
        .select('*, employees(id, full_name, currency)')
        .order('created_at', { ascending: false })
      if (tab !== 'all') {
        q = q.eq('status', tab)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as RowWithEmp[]
    },
  })

  const accruedMapQ = useQuery({
    queryKey: ['advance_requests_accrued_map', listQ.data?.map((r) => r.employee_id).join(',') ?? ''],
    enabled: allowed && !!listQ.data?.length,
    queryFn: async () => {
      const map = new Map<string, number>()
      await Promise.all(
        (listQ.data ?? []).map(async (r) => {
          const { data, error } = await supabase.rpc('accrued_salary_to_date', { p_employee_id: r.employee_id })
          if (!error) map.set(r.employee_id, Number(data ?? 0))
        }),
      )
      return map
    },
  })

  const decideMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'approved' | 'rejected' }) => {
      const { error } = await supabase
        .from('advance_requests')
        .update({
          status,
          reviewed_at: new Date().toISOString(),
          reviewed_by: user?.id ?? null,
        })
        .eq('id', id)
        .eq('status', 'pending')
      if (error) throw error
    },
    onSuccess: (_, { status }) => {
      toast.success(status === 'approved' ? 'Advance approved.' : 'Advance rejected.')
      void qc.invalidateQueries({ queryKey: ['advance_requests_admin_all'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (!allowed) {
    return <Navigate to="/" replace />
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap gap-3 text-sm">
        <Link to="/payroll" className="text-zinc-400 hover:text-white">
          ← Payroll
        </Link>
        <Link to="/hr" className="text-zinc-400 hover:text-white">
          HR workspace
        </Link>
      </div>

      <ChromeExecutiveShell
        variant="analytics"
        eyebrow="HR Financial Desk"
        title="Earned wage access queue"
        subtitle="Accrued salary is month-to-date linear proration. Trust score ties onboarding phase + HQ video completion; Phase ≥2 with full videos auto-approves requests ≤20% of accrued when submitted."
      >
        <div className="flex flex-wrap gap-2 mb-6">
          {STATUS_TAB.map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={tab === s ? 'default' : 'outline'}
              className={cn(
                tab !== s && 'border-white/15 bg-black/30 text-zinc-200',
              )}
              onClick={() => setTab(s)}
            >
              {s === 'all' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
            </Button>
          ))}
        </div>

        {listQ.isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="md" />
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.07] overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-white/10 hover:bg-transparent">
                  <TableHead className="text-zinc-400">Employee</TableHead>
                  <TableHead className="text-zinc-400 text-right">Requested</TableHead>
                  <TableHead className="text-zinc-400 text-right">Accrued (MTD)</TableHead>
                  <TableHead className="text-zinc-400 text-right">Cap (40%)</TableHead>
                  <TableHead className="text-zinc-400 text-right">Trust</TableHead>
                  <TableHead className="text-zinc-400 text-right">Trusted max (20%)</TableHead>
                  <TableHead className="text-zinc-400">Auto</TableHead>
                  <TableHead className="text-zinc-400">Repay month</TableHead>
                  <TableHead className="text-zinc-400">Status</TableHead>
                  <TableHead className="text-zinc-400">Override</TableHead>
                  <TableHead className="text-zinc-400 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(listQ.data ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} className="text-zinc-500 text-sm">
                      No requests in this filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  (listQ.data ?? []).map((r) => {
                    const name = r.employees?.full_name ?? r.employee_id
                    const ccy = r.currency
                    const accrued = accruedMapQ.data?.get(r.employee_id)
                    const cap = accrued != null ? Math.round(accrued * 0.4 * 100) / 100 : null
                    const trustedCap = accrued != null ? Math.round(accrued * 0.2 * 100) / 100 : null
                    return (
                      <TableRow key={r.id} className="border-white/10">
                        <TableCell className="text-zinc-100 font-medium">
                          <span className="flex items-center gap-2">
                            <WalletCards className="w-3.5 h-3.5 text-cyan-400/80 shrink-0" aria-hidden />
                            {name}
                          </span>
                          {r.reason ? <p className="text-[11px] text-zinc-500 mt-1 max-w-[220px]">{r.reason}</p> : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-white">{fmtMoney(Number(r.amount), ccy)}</TableCell>
                        <TableCell className="text-right tabular-nums text-emerald-300/95">
                          {accruedMapQ.isLoading ? '…' : accrued != null ? fmtMoney(accrued, ccy) : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sky-300/90">
                          {cap != null ? fmtMoney(cap, ccy) : '—'}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-zinc-200">{r.trust_score}</TableCell>
                        <TableCell className="text-right tabular-nums text-teal-300/85">
                          {trustedCap != null ? fmtMoney(trustedCap, ccy) : '—'}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.auto_approved ? <span className="text-emerald-300 font-medium">Yes</span> : '—'}
                        </TableCell>
                        <TableCell className="text-zinc-400 text-xs tabular-nums">{r.repayment_month}</TableCell>
                        <TableCell className="capitalize text-xs text-zinc-300">{r.status}</TableCell>
                        <TableCell className="text-xs">{r.admin_override ? <span className="text-amber-300">Yes</span> : '—'}</TableCell>
                        <TableCell className="text-right">
                          {r.status === 'pending' ? (
                            <div className="flex justify-end gap-2 flex-wrap">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="border-emerald-500/35 text-emerald-200 hover:bg-emerald-950/40"
                                disabled={decideMutation.isPending}
                                onClick={() => decideMutation.mutate({ id: r.id, status: 'approved' })}
                              >
                                Approve
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="border-rose-500/35 text-rose-200 hover:bg-rose-950/35"
                                disabled={decideMutation.isPending}
                                onClick={() => decideMutation.mutate({ id: r.id, status: 'rejected' })}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-zinc-500">
                              {r.reviewed_at ? r.reviewed_at.slice(0, 16).replace('T', ' ') : '—'}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </ChromeExecutiveShell>
    </div>
  )
}
