import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { useAuth } from '../../hooks/useAuth'
import { useCustodyBalance } from '../../core/custody/useCustodyBalance'
import { useCustodySubmissions } from '../../core/custody/useCustodySubmissions'
import { useSubmitCustody } from '../../core/custody/useSubmitCustody'
import NewDailyCollectionModal from '../../core/collections/NewDailyCollectionModal'
import NewDueCollectionModal from '../../core/collections/NewDueCollectionModal'
import RecordPaymentModal from '../../modules/invoices/RecordPaymentModal'
import Badge, { type BadgeVariant } from '../../components/ui/Badge'
import { supabase } from '../../lib/supabase'
import { formatUSD, formatSSP, formatDate, todayISO, currentMonthLabel, getErrorMessage } from '../../lib/utils'
import { useInvoicePaymentsSummary } from '../../modules/invoices/useInvoicePayments'
import { useCustomers } from '../../modules/invoices/useCustomers'
import ServiceWarningStrip from '@/modules/governance/ServiceWarningStrip'
import ManagerRosterServiceWarningStrip from '@/modules/governance/ManagerRosterServiceWarningStrip'
import WholesaleOverviewPanel from '@/modules/wholesale/WholesaleOverviewPanel'
import ProfitLeakageAlert from '@/components/gamification/ProfitLeakageAlert'

function statusVariant(s: string): BadgeVariant {
  if (s === 'confirmed') return 'green'
  if (s === 'discrepancy') return 'red'
  return 'amber'
}

const selectCls = 'w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

export default function WMDashboard() {
  const { user, profile } = useAuth()
  const { usd, ssp, isLoading: balLoading } = useCustodyBalance(user?.id)
  const submitMutation = useSubmitCustody()

  const [showDailyModal, setShowDailyModal] = useState(false)
  const [showDueModal,   setShowDueModal]   = useState(false)
  const [showSubmit,     setShowSubmit]     = useState(false)
  const [showInvPayment, setShowInvPayment] = useState(false)

  const { data: invPaySummary } = useInvoicePaymentsSummary(currentMonthLabel())
  const { data: customersOut = [] } = useCustomers()

  const monthStart = useMemo(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
  }, [])

  const outstandingByCustomerId = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of customersOut) m.set(c.id, c.total_outstanding)
    return m
  }, [customersOut])

  const { data: myDueFieldMonth = [] } = useQuery({
    queryKey: ['wm_due_collections_month', user?.id, monthStart],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('due_collections')
        .select('id, date, customer_name, customer_id, amount_usd, amount_ssp, status, invoice_payment_id')
        .eq('collected_by', user!.id)
        .gte('date', monthStart)
        .is('deleted_at', null)
        .order('date', { ascending: false })
        .limit(40)
      if (error) throw error
      return data ?? []
    },
  })

  const dueFieldUsd = myDueFieldMonth.reduce((s, r) => s + r.amount_usd, 0)
  const dueFieldSsp = myDueFieldMonth.reduce((s, r) => s + r.amount_ssp, 0)
  const manualDueUsd = useMemo(
    () => myDueFieldMonth.filter((r) => !r.invoice_payment_id).reduce((s, r) => s + r.amount_usd, 0),
    [myDueFieldMonth],
  )
  const manualDueSsp = useMemo(
    () => myDueFieldMonth.filter((r) => !r.invoice_payment_id).reduce((s, r) => s + r.amount_ssp, 0),
    [myDueFieldMonth],
  )
  const linkedDueUsd = useMemo(
    () => myDueFieldMonth.filter((r) => r.invoice_payment_id).reduce((s, r) => s + r.amount_usd, 0),
    [myDueFieldMonth],
  )
  const linkedDueSsp = useMemo(
    () => myDueFieldMonth.filter((r) => r.invoice_payment_id).reduce((s, r) => s + r.amount_ssp, 0),
    [myDueFieldMonth],
  )

  const [toId,   setToId]   = useState('')
  const [amtUsd, setAmtUsd] = useState('')
  const [amtSsp, setAmtSsp] = useState('')
  const [notes,  setNotes]  = useState('')
  const [subErr, setSubErr] = useState<string | null>(null)

  const { data: todayCollections = [] } = useQuery({
    queryKey: ['daily_collections_today_wm'],
    queryFn: async () => {
      const { data } = await supabase
        .from('daily_collections')
        .select('net_sales_usd')
        .eq('date', todayISO())
        .is('deleted_at', null)
      return data ?? []
    },
  })

  const { data: receivers = [] } = useQuery({
    queryKey: ['profiles_aa'],
    queryFn: async () => {
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('app_role', 'accounting_assistant')
      return data ?? []
    },
  })

  const { data: allSubs = [] } = useCustodySubmissions()
  const mySubs   = allSubs.filter((s) => s.from_profile_id === user?.id)
  const todaySubs = mySubs.filter((s) => s.submission_date === todayISO())
  const last7Days = mySubs.slice(0, 20).filter((s) => {
    const d = new Date(s.created_at ?? 0)
    const limit = new Date()
    limit.setDate(limit.getDate() - 7)
    return d >= limit
  })

  const expectedUsd = todayCollections.reduce((s, c) => s + c.net_sales_usd, 0)
  const todayStatus = todaySubs[0]?.status ?? 'none'

  async function handleSubmit() {
    setSubErr(null)
    const usdAmt = parseFloat(amtUsd) || 0
    const sspAmt = parseFloat(amtSsp) || 0
    if (!toId) { setSubErr('Select a receiver'); return }
    if (usdAmt <= 0 && sspAmt <= 0) { setSubErr('Enter at least one amount'); return }
    try {
      await submitMutation.mutateAsync({
        from_id: user!.id, to_id: toId,
        amount_usd: usdAmt, amount_ssp: sspAmt,
        expected_usd: expectedUsd, expected_ssp: 0, notes,
      })
      setShowSubmit(false)
      setAmtUsd(''); setAmtSsp(''); setNotes(''); setToId('')
    } catch (e: unknown) {
      setSubErr(getErrorMessage(e))
    }
  }

  const allClear = usd === 0 && ssp === 0 && !balLoading

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Welcome, {profile?.full_name || profile?.email}</p>
      </div>

      {profile?.id ? <ServiceWarningStrip profileId={profile.id} /> : null}
      <ManagerRosterServiceWarningStrip />

      <WholesaleOverviewPanel title="Wholesale overview" repProfileId={user?.id ?? null} />

      <ProfitLeakageAlert />

      {/* Cash in Hand */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Cash in Hand</h2>
        {allClear ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
            <p className="text-emerald-700 font-medium">All clear — submitted</p>
            <p className="text-sm text-emerald-500 mt-0.5">No cash in hand</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">USD in Hand</p>
              <p className="mt-1 text-2xl font-semibold text-primary">{formatUSD(usd)}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">SSP in Hand</p>
              <p className="mt-1 text-2xl font-semibold text-primary">{formatSSP(ssp)}</p>
            </div>
          </div>
        )}
      </section>

      {/* Today's Status */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Today's Status</h2>
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Expected from ERP</span>
            <span className="font-mono tabular-nums font-medium">{formatUSD(expectedUsd)}</span>
          </div>
          <p className="text-xs text-muted-foreground border-t border-border pt-2">
            After you <strong>Record Collection</strong> with the cash the cashier gives you (matching net sales), that cash is added to <strong>Cash in Hand</strong> so you can <strong>Submit Cash to AA</strong> for approval.
          </p>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Submitted today</span>
            <span className="font-mono tabular-nums font-medium">{formatUSD(todaySubs[0]?.amount_usd ?? 0)}</span>
          </div>
          <div className="flex justify-between items-center text-sm">
            <span className="text-muted-foreground">Status</span>
            {todayStatus === 'none' ? (
              <Badge label="Not submitted" variant="gray" />
            ) : (
              <Badge label={todayStatus.charAt(0).toUpperCase() + todayStatus.slice(1)} variant={statusVariant(todayStatus)} />
            )}
          </div>
        </div>
      </section>

      {/* Quick Actions */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Quick Actions</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Record Collection',    sub: 'Net sales + cash from cashier', onClick: () => setShowDailyModal(true),  color: 'border-primary/30 bg-primary/5 hover:bg-primary/10 text-primary' },
            { label: 'Submit Cash to AA',    sub: 'Hand over cash',          onClick: () => setShowSubmit(true),     color: 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700' },
            { label: 'Record Due Collection', sub: 'Cash from reps / sales',      onClick: () => setShowDueModal(true),   color: 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700' },
            { label: 'Record Invoice Payment', sub: 'Allocate to invoices', onClick: () => setShowInvPayment(true), color: 'border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700' },
          ].map(({ label, sub, onClick, color }) => (
            <button
              key={label}
              onClick={onClick}
              className={cn('rounded-xl border-2 p-4 text-left transition-colors', color)}
            >
              <p className="font-semibold text-sm">{label}</p>
              <p className="text-xs mt-0.5 opacity-70">{sub}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Field due collections vs invoice module */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Due sales cash (this month)</h2>
        <p className="text-xs text-muted-foreground mb-3">
          <strong>Manual field cash</strong> (below) is what you record under &quot;Record Due Collection&quot;. Rows tagged <strong>Invoice payment</strong> are created automatically when you use <strong>Record Invoice Payment</strong> so due collections stay in sync with the invoice module. All of these amounts count toward <strong>cash in hand</strong> for WM when you are the collector.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Manual — USD</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{formatUSD(manualDueUsd)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Manual — SSP</p>
            <p className="mt-1 text-lg font-semibold text-foreground">{formatSSP(manualDueSsp)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Invoice pay — USD</p>
            <p className="mt-1 text-lg font-semibold text-emerald-700">{formatUSD(linkedDueUsd)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Invoice pay — SSP</p>
            <p className="mt-1 text-lg font-semibold text-emerald-700">{formatSSP(linkedDueSsp)}</p>
          </div>
        </div>
        <p className="text-xs text-muted-foreground mb-3">Combined due rows this month: {formatUSD(dueFieldUsd)}{dueFieldSsp > 0 && <> · {formatSSP(dueFieldSsp)}</>}</p>
        {myDueFieldMonth.length === 0 ? (
          <p className="text-sm text-muted-foreground">No due collections recorded by you this month.</p>
        ) : (
          <div className="rounded-xl border border-border bg-card divide-y divide-border max-h-64 overflow-y-auto">
            {myDueFieldMonth.map((r) => {
              const openInv = r.customer_id ? outstandingByCustomerId.get(r.customer_id) : undefined
              return (
                <div key={r.id} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">
                      {r.customer_name}
                      {r.invoice_payment_id && (
                        <span className="ml-2 text-[10px] uppercase font-medium text-emerald-700">Invoice payment</span>
                      )}
                      {!r.invoice_payment_id && r.customer_id && (
                        <span className="ml-2 text-[10px] uppercase text-primary">Inv. linked</span>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDate(r.date)} · {r.status}</p>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="font-mono tabular-nums">{formatUSD(r.amount_usd)}{r.amount_ssp > 0 && <span className="text-muted-foreground"> · {formatSSP(r.amount_ssp)}</span>}</p>
                    {r.customer_id != null && openInv !== undefined && (
                      <p className="text-xs text-muted-foreground">Open invoices: <span className="font-mono text-destructive">{formatUSD(openInv)}</span></p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Invoice payments (this month)</h2>
        <p className="text-xs text-muted-foreground mb-3">Totals from <strong>Record Invoice Payment</strong> (allocated to invoices in the Invoices module).</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Collected USD</p>
            <p className="mt-1 text-xl font-semibold text-emerald-600">{formatUSD(invPaySummary?.total_usd ?? 0)}</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Collected SSP</p>
            <p className="mt-1 text-xl font-semibold text-emerald-600">{formatSSP(invPaySummary?.total_ssp ?? 0)}</p>
          </div>
        </div>
      </section>

      {/* Submit Form */}
      {showSubmit && (
        <section className="rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Submit Cash to AA</h2>
            <Button variant="ghost" size="sm" onClick={() => setShowSubmit(false)}>Cancel</Button>
          </div>
          <div>
            <Label className="mb-1.5 block">Receiver (AA)</Label>
            <select value={toId} onChange={(e) => setToId(e.target.value)} className={selectCls}>
              <option value="">Select…</option>
              {receivers.map((r) => (
                <option key={r.id} value={r.id}>{r.full_name || r.email}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block">USD Amount</Label>
              <Input type="number" min="0" step="0.01" value={amtUsd} onChange={(e) => setAmtUsd(e.target.value)} placeholder="0.00" />
            </div>
            <div>
              <Label className="mb-1.5 block">SSP Amount</Label>
              <Input type="number" min="0" step="0.01" value={amtSsp} onChange={(e) => setAmtSsp(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div>
            <Label className="mb-1.5 block">Notes (optional)</Label>
            <Input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          {subErr && <p className="text-sm text-destructive">{subErr}</p>}
          <p className="text-xs text-muted-foreground">Expected from ERP today: {formatUSD(expectedUsd)}</p>
          <Button className="w-full" onClick={handleSubmit} disabled={submitMutation.isPending}>
            {submitMutation.isPending ? 'Submitting…' : 'Submit Cash'}
          </Button>
        </section>
      )}

      {/* Recent Submissions */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Recent Submissions (7 days)</h2>
        {last7Days.length === 0 ? (
          <p className="text-sm text-muted-foreground">No submissions in the last 7 days.</p>
        ) : (
          <div className="rounded-xl border border-border bg-card divide-y divide-border">
            {last7Days.map((s) => (
              <div key={s.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{formatDate(s.submission_date)}</p>
                  <p className="text-xs text-muted-foreground">
                    To: {s.to_profile?.full_name || s.to_profile?.email || 'AA'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono tabular-nums">{formatUSD(s.amount_usd)}</p>
                  {s.amount_ssp > 0 && <p className="text-xs font-mono tabular-nums text-muted-foreground">{formatSSP(s.amount_ssp)}</p>}
                  <Badge label={s.status.charAt(0).toUpperCase() + s.status.slice(1)} variant={statusVariant(s.status)} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {showDailyModal && <NewDailyCollectionModal onClose={() => setShowDailyModal(false)} />}
      {showDueModal   && <NewDueCollectionModal   onClose={() => setShowDueModal(false)} />}
      {showInvPayment && <RecordPaymentModal      onClose={() => setShowInvPayment(false)} />}
    </div>
  )
}
