import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Link } from 'react-router-dom'
import { CalendarOff } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { queryKeys } from '../../../lib/queryKeys'
import { getErrorMessage } from '../../../lib/utils'
import type { Enums } from '../../../types/database'
import { LEAVE_STATUS_LABELS, LEAVE_TYPE_LABELS } from './leaveLabels'
import { useMyLeaveRequests } from './useLeaveRequests'
import { usePayrollEmployeeRow } from './usePayrollEmployeeRow'

function dayCountInclusive(start: string, end: string): number {
  const a = new Date(start + 'T12:00:00')
  const b = new Date(end + 'T12:00:00')
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0
  const ms = 86400000
  return Math.round((b.getTime() - a.getTime()) / ms) + 1
}

export default function MyTimeOffPanel({ profileId }: { profileId?: string }) {
  const qc = useQueryClient()
  const { data: employee, isLoading: empLoad } = usePayrollEmployeeRow(profileId)
  const { data: requests = [], isLoading: reqLoad } = useMyLeaveRequests(employee?.id)

  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [leaveType, setLeaveType] = useState<Enums<'leave_type'>>('annual')
  const [reason, setReason] = useState('')

  const submit = useMutation({
    mutationFn: async () => {
      if (!employee?.id) throw new Error('No payroll row.')
      if (!start || !end) throw new Error('Choose start and end dates.')
      const { error } = await supabase.from('leave_requests').insert({
        employee_id: employee.id,
        start_date: start,
        end_date: end,
        leave_type: leaveType,
        reason: reason.trim() || null,
        status: 'pending',
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Leave request submitted.')
      setReason('')
      void qc.invalidateQueries({ queryKey: queryKeys.leaveRequests.mine(employee!.id) })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const previewDays = start && end ? dayCountInclusive(start, end) : 0

  if (!profileId) {
    return null
  }

  if (empLoad) {
    return <p className="text-sm text-muted-foreground mb-5">Loading payroll profile…</p>
  }

  if (!employee) {
    return (
      <div className="rounded-xl border border-border/90 p-5 mb-5 shadow-sm border-l-[3px] border-l-violet-400/40 bg-gradient-to-br from-violet-50/70 via-card to-card dark:from-violet-950/20">
        <div className="flex items-start gap-2 mb-2">
          <CalendarOff className="w-5 h-5 text-violet-600 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold">My time off</h2>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Your account is not linked to a payroll employee row yet. After HR links you in Payroll, you can request
              leave here and see your balance.
            </p>
            <Button type="button" variant="secondary" size="sm" className="mt-3" asChild>
              <Link to="/profile#payroll-linkage">Payroll linkage</Link>
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-border/90 p-5 mb-5 shadow-sm border-l-[3px] border-l-violet-400/40 bg-gradient-to-br from-violet-50/70 via-card to-card dark:from-violet-950/20">
      <h2 className="text-sm font-semibold mb-1">My time off</h2>
      <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
        Request sick, annual, or compassionate leave. HR approves requests; approved days are deducted from your
        remaining balance automatically.
      </p>

      <div className="flex flex-wrap gap-4 mb-5 text-sm">
        <div>
          <span className="text-muted-foreground">Annual entitlement</span>
          <p className="font-semibold tabular-nums">{employee.total_leave_days} days</p>
        </div>
        <div>
          <span className="text-muted-foreground">Remaining</span>
          <p className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {employee.remaining_leave_days} days
          </p>
        </div>
        {employee.department ? (
          <div>
            <span className="text-muted-foreground">Department</span>
            <p className="font-medium">{employee.department}</p>
          </div>
        ) : null}
      </div>

      <div className="rounded-lg border border-border bg-card/60 p-4 space-y-3 mb-6">
        <p className="text-xs font-semibold text-foreground uppercase tracking-wide">New request</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="leave-start">Start date</Label>
            <Input
              id="leave-start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="max-w-[16rem]"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="leave-end">End date</Label>
            <Input
              id="leave-end"
              type="date"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className="max-w-[16rem]"
            />
          </div>
        </div>
        {previewDays > 0 ? (
          <p className="text-xs text-muted-foreground">
            Inclusive calendar days in this window:{' '}
            <span className="font-medium text-foreground">{previewDays}</span> (matches payroll calculation)
          </p>
        ) : null}

        <div className="space-y-1.5">
          <Label htmlFor="leave-type">Type</Label>
          <select
            id="leave-type"
            value={leaveType}
            onChange={(e) => setLeaveType(e.target.value as Enums<'leave_type'>)}
            className="w-full max-w-md rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            {(Object.keys(LEAVE_TYPE_LABELS) as Enums<'leave_type'>[]).map((k) => (
              <option key={k} value={k}>
                {LEAVE_TYPE_LABELS[k]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="leave-reason">Reason (optional)</Label>
          <Textarea
            id="leave-reason"
            placeholder="Brief note for HR"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className="resize-none"
          />
        </div>

        <Button
          type="button"
          onClick={() => submit.mutate()}
          disabled={submit.isPending || !start || !end}
          size="sm"
        >
          {submit.isPending ? 'Submitting…' : 'Submit request'}
        </Button>
      </div>

      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Your requests</p>
        {reqLoad ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">No requests yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border overflow-hidden text-sm">
            {requests.map((r) => (
              <li key={r.id} className="px-3 py-2.5 flex flex-wrap gap-2 justify-between bg-card/40">
                <div>
                  <span className="font-medium">{LEAVE_TYPE_LABELS[r.leave_type]}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    · {r.start_date} → {r.end_date}{' '}
                  </span>
                  <span className="tabular-nums text-muted-foreground">({r.day_count}d)</span>
                  {r.reason ? (
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{r.reason}</p>
                  ) : null}
                </div>
                <span
                  className={
                    r.status === 'approved'
                      ? 'text-emerald-600 shrink-0'
                      : r.status === 'rejected'
                        ? 'text-destructive shrink-0'
                        : 'text-amber-700 dark:text-amber-400 shrink-0'
                  }
                >
                  {LEAVE_STATUS_LABELS[r.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
