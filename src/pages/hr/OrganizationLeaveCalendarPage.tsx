import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '../../hooks/useAuth'
import { canManagePayrollStaff } from '../../modules/payroll/payrollStaffAccess'
import { useSettingsStore } from '../../store/useSettingsStore'
import { isOrgModuleEnabled } from '../../modules/admin/moduleConfig'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import { cn, getErrorMessage } from '../../lib/utils'
import Badge from '@/components/ui/Badge'
import {
  useLeaveDepartmentCoverage,
  useOrganizationLeaveMonth,
  usePendingLeaveRequests,
} from '../../modules/hr/leave/useLeaveRequests'
import { LEAVE_TYPE_LABELS } from '../../modules/hr/leave/leaveLabels'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function isoFromDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function leaveOverlapsDay(start: string, end: string, iso: string): boolean {
  return start <= iso && end >= iso
}

export default function OrganizationLeaveCalendarPage() {
  const { effectiveRole, user } = useAuth()
  const modulesEnabled = useSettingsStore((s) => s.modulesEnabled)
  const payrollLive = isOrgModuleEnabled(modulesEnabled, 'payroll')
  const qc = useQueryClient()

  const now = new Date()
  const [cursor, setCursor] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1))
  const year = cursor.getFullYear()
  const month = cursor.getMonth() + 1

  const canAccess = canManagePayrollStaff(effectiveRole)
  const { data: monthRows = [], isLoading: loadMonth } = useOrganizationLeaveMonth(year, month, canAccess && payrollLive)
  const { data: pending = [], isLoading: loadPending } = usePendingLeaveRequests(canAccess && payrollLive)

  const [selectedPendingId, setSelectedPendingId] = useState<string | null>(null)
  const { data: coverage, isFetching: covLoading } = useLeaveDepartmentCoverage(
    selectedPendingId,
    !!selectedPendingId,
  )

  const { gridCells, isoByCellIndex } = useMemo(() => {
    const first = new Date(year, month - 1, 1)
    const startPad = first.getDay()
    const daysInMonth = new Date(year, month, 0).getDate()
    const total = startPad + daysInMonth
    const rows = Math.ceil(total / 7) * 7
    const cells: { kind: 'empty' | 'day'; dom?: number }[] = []
    const isoMap: Record<number, string> = {}

    for (let i = 0; i < rows; i++) {
      const dom = i - startPad + 1
      if (dom < 1 || dom > daysInMonth) {
        cells.push({ kind: 'empty' })
      } else {
        cells.push({ kind: 'day', dom })
        const d = new Date(year, month - 1, dom)
        isoMap[i] = isoFromDate(d)
      }
    }
    return { gridCells: cells, isoByCellIndex: isoMap }
  }, [year, month])

  const mutateDecision = useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string
      status: 'approved' | 'rejected'
    }) => {
      const { error } = await supabase
        .from('leave_requests')
        .update({
          status,
          reviewed_at: new Date().toISOString(),
          reviewed_by: user?.id ?? null,
        })
        .eq('id', id)
        .eq('status', 'pending')
      if (error) throw error
    },
    onSuccess: (_, vars) => {
      toast.success(vars.status === 'approved' ? 'Leave approved.' : 'Leave rejected.')
      void qc.invalidateQueries({ queryKey: queryKeys.leaveRequests.pending() })
      void qc.invalidateQueries({ queryKey: queryKeys.leaveRequests.orgMonth(year, month) })
      void qc.invalidateQueries({ queryKey: queryKeys.employees.all() })
      void qc.invalidateQueries({ queryKey: ['employees'], exact: false })
      void qc.invalidateQueries({ queryKey: ['leave_requests'], exact: false })
      setSelectedPendingId(null)
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (!canAccess || !payrollLive) {
    return <Navigate to="/hr" replace />
  }

  return (
    <div className="max-w-6xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">HIFE HR Suite · 2026</p>
          <h1 className="text-2xl font-semibold tracking-tight mt-1">Organization leave calendar</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Approved and pending requests for payroll-linked staff. Approve requests to debit annual balances.
          </p>
        </div>
        <Link to="/hr" className="text-sm font-medium text-primary hover:underline">
          ← HR workspace
        </Link>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setCursor(new Date(year, month - 2, 1))}
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <span className="text-sm font-semibold min-w-[10rem] text-center">
              {cursor.toLocaleString(undefined, { month: 'long', year: 'numeric' })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8"
              onClick={() => setCursor(new Date(year, month, 1))}
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={() => setCursor(new Date(now.getFullYear(), now.getMonth(), 1))}>
            This month
          </Button>
        </div>

        {loadMonth ? (
          <p className="text-sm text-muted-foreground">Loading calendar…</p>
        ) : (
          <>
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wide text-muted-foreground font-medium pb-2">
              {WEEKDAYS.map((w) => (
                <div key={w}>{w}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {gridCells.map((cell, idx) =>
                cell.kind === 'empty' ? (
                  <div key={idx} className="aspect-square rounded-md bg-muted/20 min-h-[3.5rem]" />
                ) : (
                  <div
                    key={idx}
                    className="aspect-square rounded-md border border-border/80 bg-muted/10 p-1 text-[10px] flex flex-col min-h-[3.5rem] overflow-hidden"
                  >
                    <span className="font-semibold text-foreground tabular-nums">{cell.dom}</span>
                    <div className="flex flex-col gap-0.5 mt-0.5 overflow-y-auto">
                      {monthRows
                        .filter((r) => leaveOverlapsDay(r.start_date, r.end_date, isoByCellIndex[idx]))
                        .map((r) => (
                          <span
                            key={r.id}
                            className={cn(
                              'truncate rounded px-0.5 py-px border text-[9px] leading-tight',
                              r.status === 'approved'
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                                : 'bg-amber-500/15 border-amber-500/35 text-amber-900 dark:text-amber-100',
                            )}
                            title={`${r.employees?.full_name ?? 'Staff'} · ${LEAVE_TYPE_LABELS[r.leave_type]}`}
                          >
                            {r.employees?.full_name?.split(' ')[0] ?? '—'} · {LEAVE_TYPE_LABELS[r.leave_type][0]}
                          </span>
                        ))}
                    </div>
                  </div>
                ),
              )}
            </div>
          </>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm space-y-4">
        <h2 className="text-sm font-semibold">Pending approvals</h2>
        <p className="text-xs text-muted-foreground">
          Select a row to see coverage: how many other employees in the same department already have{' '}
          <strong className="text-foreground">approved</strong> leave overlapping these dates.
        </p>

        {loadPending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">No pending requests.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm overflow-hidden">
            {pending.map((row) => {
              const open = selectedPendingId === row.id
              const covCount =
                typeof coverage?.approved_peers_overlapping === 'number'
                  ? coverage.approved_peers_overlapping
                  : undefined
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedPendingId(open ? null : row.id)}
                    className={cn(
                      'w-full text-left px-4 py-3 flex flex-wrap gap-2 justify-between hover:bg-muted/40 transition-colors',
                      open && 'bg-muted/30',
                    )}
                  >
                    <div>
                      <p className="font-medium">{row.employees?.full_name ?? 'Staff'}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.employees?.department || 'Department not set'} · {row.start_date} → {row.end_date} ({row.day_count}{' '}
                        days){' · '}
                        {LEAVE_TYPE_LABELS[row.leave_type]}
                      </p>
                      {row.reason ? <p className="text-xs text-muted-foreground mt-1 italic line-clamp-2">{row.reason}</p> : null}
                    </div>
                    <Badge variant="amber" label="Pending" />
                  </button>

                  {open ? (
                    <div className="px-4 py-4 bg-muted/20 border-t border-border space-y-3">
                      <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs space-y-1">
                        <p className="font-semibold text-foreground">Coverage check (same department)</p>
                        {coverage?.error === 'not_found' ? (
                          <p className="text-muted-foreground">Could not compute coverage.</p>
                        ) : covLoading ? (
                          <p className="text-muted-foreground">Loading coverage…</p>
                        ) : covCount !== undefined ? (
                          <p>
                            <strong className="text-foreground tabular-nums">{covCount}</strong> other employees with{' '}
                            <strong className="text-foreground">approved</strong> leave overlapping this window — excluding{' '}
                            {row.employees?.full_name ?? 'requester'}.
                          </p>
                        ) : (
                          <p className="text-muted-foreground">No coverage data.</p>
                        )}
                        <p className="text-[10px] text-muted-foreground">
                          Matches use department on the payroll row (including “no department” as one bucket).
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => mutateDecision.mutate({ id: row.id, status: 'approved' })}
                          disabled={mutateDecision.isPending}
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => mutateDecision.mutate({ id: row.id, status: 'rejected' })}
                          disabled={mutateDecision.isPending}
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <section className="rounded-xl border border-dashed border-border bg-muted/15 px-4 py-4 text-xs text-muted-foreground">
        <p className="font-medium text-foreground text-sm mb-1">Reminder</p>
        <ul className="list-disc pl-4 space-y-1">
          <li>Approving a request runs in one transaction with the payroll balance debit.</li>
          <li>Insufficient remaining days surfaces as an error — adjust entitlement in Payroll (employee row).</li>
        </ul>
      </section>
    </div>
  )
}
