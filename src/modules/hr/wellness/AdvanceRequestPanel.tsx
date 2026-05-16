import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Link } from 'react-router-dom'
import { WalletCards } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { getErrorMessage } from '../../../lib/utils'
import { usePayrollEmployeeRow } from '../leave/usePayrollEmployeeRow'
import { useEwaTrustPreview } from './useEwaTrustPreview'
import type { Enums, Tables } from '../../../types/database'

type AdvanceRow = Tables<'advance_requests'>

const ADVANCE_STATUS_LABELS: Record<Enums<'advance_request_status'>, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

function repaymentMonthFirst(isoMonth: string): string {
  const d = new Date(isoMonth + 'T12:00:00')
  if (Number.isNaN(d.getTime())) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}-01`
}

export default function AdvanceRequestPanel({ profileId }: { profileId?: string }) {
  const qc = useQueryClient()
  const { data: emp, isLoading } = usePayrollEmployeeRow(profileId)

  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [repayMonth, setRepayMonth] = useState(() => {
    const n = new Date()
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`
  })

  const trustPreview = useEwaTrustPreview(emp?.id)

  const accruedQ = useQuery({
    queryKey: ['accrued_salary_to_date', emp?.id ?? ''],
    enabled: !!emp?.id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('accrued_salary_to_date', { p_employee_id: emp!.id })
      if (error) throw error
      return Number(data ?? 0)
    },
  })

  const listQ = useQuery({
    queryKey: ['advance_requests', 'mine', emp?.id ?? ''],
    enabled: !!emp?.id,
    queryFn: async (): Promise<AdvanceRow[]> => {
      const { data, error } = await supabase
        .from('advance_requests')
        .select('*')
        .eq('employee_id', emp!.id)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AdvanceRow[]
    },
  })

  const submit = useMutation({
    mutationFn: async () => {
      if (!emp) throw new Error('No payroll employee linked.')
      const n = parseFloat(amount)
      if (!Number.isFinite(n) || n <= 0) throw new Error('Enter a valid amount.')
      const rep = repaymentMonthFirst(`${repayMonth}-01`)
      if (!rep) throw new Error('Choose repayment month.')
      const { data: ins, error } = await supabase
        .from('advance_requests')
        .insert({
          employee_id: emp.id,
          currency: emp.currency,
          amount: Math.round(n * 100) / 100,
          reason: reason.trim() || null,
          status: 'pending',
          repayment_month: rep,
          admin_override: false,
        })
        .select('id')
        .single()
      if (error) throw error
      const { data: fresh, error: e2 } = await supabase
        .from('advance_requests')
        .select('status,auto_approved')
        .eq('id', ins.id)
        .single()
      if (e2) throw e2
      return fresh as { status: Enums<'advance_request_status'>; auto_approved: boolean }
    },
    onSuccess: (fresh) => {
      toast.success(
        fresh.auto_approved ? 'Trusted advance approved instantly (≤20% of accrued).' : 'Advance submitted for review.',
      )
      setAmount('')
      setReason('')
      void qc.invalidateQueries({ queryKey: ['advance_requests', 'mine', emp!.id] })
      void qc.invalidateQueries({ queryKey: ['ewa_trust_preview', emp!.id] })
      void qc.invalidateQueries({ queryKey: ['advance_requests_admin_all'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (!profileId) return null

  if (isLoading) return <p className="text-sm text-muted-foreground mb-5">Loading payroll row…</p>

  if (!emp) {
    return (
      <div className="rounded-xl border border-border/90 p-5 mb-5 shadow-sm border-l-[3px] border-l-teal-400/40 bg-gradient-to-br from-teal-50/70 via-card to-card dark:from-teal-950/20">
        <h2 className="text-sm font-semibold mb-1 flex items-center gap-2">
          <WalletCards className="w-4 h-4" />
          Salary advance requests
        </h2>
        <p className="text-xs text-muted-foreground mb-2">
          Link your payroll profile first — then you can request an advance against accrued pay (capped at 40% unless an
          administrator overrides).
        </p>
        <Button type="button" variant="secondary" size="sm" asChild>
          <Link to="/profile#payroll-linkage">Payroll linkage</Link>
        </Button>
      </div>
    )
  }

  const accrued = accruedQ.data ?? 0
  const cap = Math.round(accrued * 0.4 * 100) / 100

  return (
    <div className="rounded-xl border border-border/90 p-5 mb-5 shadow-sm border-l-[3px] border-l-teal-400/40 bg-gradient-to-br from-teal-50/70 via-card to-card dark:from-teal-950/20">
      <h2 className="text-sm font-semibold mb-1 flex items-center gap-2">
        <WalletCards className="w-4 h-4" />
        Salary advance requests
      </h2>
      <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
        Advances are capped at <strong className="text-foreground">40%</strong> of accrued gross pay this month unless an administrator submits an override on your behalf.{' '}
        <strong className="text-foreground">Trusted onboarding path:</strong> When you are in Phase 2 or higher with{' '}
        <strong className="text-foreground">100%</strong> HQ battlecard video completion, requests up to{' '}
        <strong className="text-foreground">20%</strong> of accrued pay can be{' '}
        <strong className="text-foreground">auto-approved</strong> at submission — trust score reflects video progress.
      </p>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm mb-4">
        <div>
          <p className="text-muted-foreground text-xs">Accrued gross (MTD)</p>
          <p className="font-semibold tabular-nums">
            {accruedQ.isLoading ? '…' : `${accrued.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${emp.currency}`}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground text-xs">Advance cap (40%)</p>
          <p className="font-semibold tabular-nums text-teal-800 dark:text-teal-300">
            {cap.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {emp.currency}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground text-xs">Trusted instant cap (20%)</p>
          <p className="font-semibold tabular-nums text-emerald-800 dark:text-emerald-300">
            {(Math.round(accrued * 0.2 * 100) / 100).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            {emp.currency}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground text-xs">Trust score</p>
          <p className="font-semibold tabular-nums">
            {trustPreview.isLoading ? '…' : `${trustPreview.data?.trustScore ?? 0}/100`}
          </p>
        </div>
      </div>

      {trustPreview.data?.qualifiesInstant ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-950 dark:text-emerald-50 mb-4 leading-relaxed">
          <strong>Trusted path active.</strong> Submitting up to the 20% ceiling can clear instantly — finish every HQ lobby
          refresher on your HR onboarding board if anything is still outstanding.
        </div>
      ) : trustPreview.data && trustPreview.data.totalVideos > 0 ? (
        <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground mb-4 leading-relaxed">
          Complete HQ battlecard videos ({trustPreview.data.completedVideos}/{trustPreview.data.totalVideos}) and reach Phase 2
          for instant approvals within the 20% accrued band.
        </div>
      ) : null}

      <div className="rounded-lg border border-border bg-card/70 p-4 space-y-3 mb-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="adv-amt">Amount ({emp.currency})</Label>
            <Input
              id="adv-amt"
              type="number"
              min={0}
              step="0.01"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="adv-repay">Repayment month</Label>
            <Input id="adv-repay" type="month" value={repayMonth} onChange={(e) => setRepayMonth(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="adv-reason">Reason (optional)</Label>
          <Textarea id="adv-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="resize-none" />
        </div>
        <Button type="button" size="sm" disabled={submit.isPending || !amount} onClick={() => submit.mutate()}>
          {submit.isPending ? 'Submitting…' : 'Submit advance request'}
        </Button>
      </div>

      <div>
        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Your requests</p>
        {listQ.isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (listQ.data?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">No requests yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border text-sm overflow-hidden">
            {listQ.data!.map((r) => (
              <li key={r.id} className="px-3 py-2 flex justify-between gap-2 bg-card/40">
                <div>
                  <span className="font-medium tabular-nums">{r.amount}</span>{' '}
                  <span className="text-muted-foreground">{r.currency}</span>
                  <span className="text-muted-foreground"> · repayment {r.repayment_month}</span>
                  {r.reason ? <p className="text-xs text-muted-foreground mt-0.5">{r.reason}</p> : null}
                </div>
                <span
                  className={
                    r.status === 'approved'
                      ? 'text-emerald-600 shrink-0 inline-flex flex-col items-end gap-0.5'
                      : r.status === 'rejected'
                        ? 'text-destructive shrink-0'
                        : 'text-amber-700 dark:text-amber-400 shrink-0 text-xs capitalize'
                  }
                >
                  <span>{ADVANCE_STATUS_LABELS[r.status]}</span>
                  {r.auto_approved ? (
                    <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 normal-case">
                      Auto-trusted
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
