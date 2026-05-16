import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useAuth } from '../../hooks/useAuth'
import { useCustodyBalance } from './useCustodyBalance'
import { useCustodySubmissions } from './useCustodySubmissions'
import { useSubmitCustody } from './useSubmitCustody'
import ConfirmReceiptModal from './ConfirmReceiptModal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import Badge from '../../components/ui/Badge'
import { supabase } from '../../lib/supabase'
import { formatUSD, formatSSP, formatDate, todayISO, getErrorMessage } from '../../lib/utils'
import Spinner from '../../components/ui/Spinner'
import type { CustodySubmissionRow } from './useCustodySubmissions'
import type { BadgeVariant } from '../../components/ui/Badge'
import CustodyOversightPanel from './CustodyOversightPanel'
import { effectiveAppRole, canViewCustodyOrgOverview } from './custodyAccess'

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring w-full'

function statusVariant(s: string): BadgeVariant {
  if (s === 'confirmed') return 'green'
  if (s === 'discrepancy') return 'red'
  return 'amber'
}

function SubmitTab() {
  const { user } = useAuth()
  const { usd, ssp } = useCustodyBalance(user?.id)
  const submitMutation = useSubmitCustody()

  const [toId, setToId]         = useState('')
  const [amtUsd, setAmtUsd]     = useState('')
  const [amtSsp, setAmtSsp]     = useState('')
  const [notes, setNotes]       = useState('')
  const [error, setError]       = useState<string | null>(null)
  const [success, setSuccess]   = useState(false)
  const [pendingSubmit, setPendingSubmit] = useState<{
    usdAmt: number; sspAmt: number; recipientName: string
  } | null>(null)

  const { data: todayCollections } = useQuery({
    queryKey: ['daily_collections_today'],
    queryFn: async () => {
      const { data } = await supabase
        .from('daily_collections')
        .select('net_sales_usd')
        .eq('date', todayISO())
        .is('deleted_at', null)
      return data ?? []
    },
  })
  const expectedUsd = (todayCollections ?? []).reduce((s, c) => s + c.net_sales_usd, 0)

  const { data: receivers } = useQuery({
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
  const mySubs = allSubs.filter((s) => s.from_profile_id === user?.id)

  async function doSubmit(usdAmt: number, sspAmt: number) {
    try {
      await submitMutation.mutateAsync({
        from_id:      user!.id,
        to_id:        toId,
        amount_usd:   usdAmt,
        amount_ssp:   sspAmt,
        expected_usd: expectedUsd,
        expected_ssp: 0,
        notes:        notes.trim() || null,
      })
      setAmtUsd(''); setAmtSsp(''); setNotes('')
      setPendingSubmit(null)
      setSuccess(true)
    } catch (e: unknown) {
      setPendingSubmit(null)
      setError(getErrorMessage(e))
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null); setSuccess(false)
    if (!toId) { setError('Select a recipient'); return }
    const usdAmt = parseFloat(amtUsd) || 0
    const sspAmt = parseFloat(amtSsp) || 0
    if (usdAmt === 0 && sspAmt === 0) { setError('Enter at least one amount'); return }
    const recipient = receivers?.find((r) => r.id === toId)
    const recipientName = recipient?.full_name || recipient?.email || toId
    setPendingSubmit({ usdAmt, sspAmt, recipientName })
  }

  return (
    <div className="space-y-6">
      {/* Cash in hand */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Cash in Hand (USD)</p>
          <p className="text-xl font-bold font-mono tabular-nums">{formatUSD(usd)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Cash in Hand (SSP)</p>
          <p className="text-xl font-bold font-mono tabular-nums">{formatSSP(ssp)}</p>
        </div>
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 col-span-2">
          <p className="text-[10px] font-semibold text-primary uppercase tracking-widest mb-1">Expected from Today's Sales</p>
          <p className="text-xl font-bold font-mono tabular-nums text-primary">{formatUSD(expectedUsd)}</p>
          <p className="text-xs text-primary/60 mt-1">Net sales from ERP</p>
        </div>
      </div>

      {/* Submit form */}
      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold mb-4">Submit Cash to Accounting</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Submit to</Label>
            <select value={toId} onChange={(e) => setToId(e.target.value)} className={selectCls} required>
              <option value="">Select accounting assistant…</option>
              {(receivers ?? []).map((r) => (
                <option key={r.id} value={r.id}>{r.full_name || r.email}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Amount USD</Label>
              <Input type="number" min="0" step="0.01" value={amtUsd} onChange={(e) => setAmtUsd(e.target.value)} placeholder="0.00" />
            </div>
            <div className="space-y-1.5">
              <Label>Amount SSP</Label>
              <Input type="number" min="0" step="0.01" value={amtSsp} onChange={(e) => setAmtSsp(e.target.value)} placeholder="0.00" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Notes (optional)</Label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              placeholder="Any notes about this submission…"
            />
          </div>
          {error   && <p className="text-sm text-destructive">{error}</p>}
          {success && <p className="text-sm text-emerald-600">Submission recorded. Your balance has been updated.</p>}
          <Button type="submit" disabled={submitMutation.isPending} className="w-full">
            {submitMutation.isPending ? 'Submitting…' : 'Submit Cash'}
          </Button>
        </form>
      </div>

      {pendingSubmit && (
        <ConfirmModal
          title="Confirm Cash Submission"
          confirmLabel="Submit"
          isPending={submitMutation.isPending}
          onConfirm={() => doSubmit(pendingSubmit.usdAmt, pendingSubmit.sspAmt)}
          onCancel={() => setPendingSubmit(null)}
        >
          <div className="rounded-lg bg-muted/50 p-3 space-y-1 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Recipient:</span><span>{pendingSubmit.recipientName}</span></div>
            {pendingSubmit.usdAmt > 0 && <div className="flex justify-between"><span className="text-muted-foreground">USD:</span><span className="font-mono tabular-nums">{formatUSD(pendingSubmit.usdAmt)}</span></div>}
            {pendingSubmit.sspAmt > 0 && <div className="flex justify-between"><span className="text-muted-foreground">SSP:</span><span className="font-mono tabular-nums">{formatSSP(pendingSubmit.sspAmt)}</span></div>}
          </div>
        </ConfirmModal>
      )}

      {/* History */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h2 className="text-sm font-semibold">My Submission History</h2>
        </div>
        {mySubs.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No submissions yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">USD</TableHead>
                <TableHead className="text-right">SSP</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mySubs.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-muted-foreground">{formatDate(s.submission_date)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatUSD(s.amount_usd)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatSSP(s.amount_ssp)}</TableCell>
                  <TableCell><Badge label={s.status} variant={statusVariant(s.status)} /></TableCell>
                  <TableCell className="text-muted-foreground max-w-[180px] truncate">{s.notes || s.discrepancy_note || '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  )
}

function ConfirmTab() {
  const { user } = useAuth()
  const { usd, ssp } = useCustodyBalance(user?.id)
  const { data: allSubs = [], isLoading } = useCustodySubmissions()

  const [confirming, setConfirming] = useState<CustodySubmissionRow | null>(null)
  const [view, setView] = useState<'pending' | 'history'>('pending')

  const pending = allSubs.filter((s) => s.status === 'pending')
  const history = allSubs.filter((s) => s.status !== 'pending')
  const rows    = view === 'pending' ? pending : history

  return (
    <div className="space-y-6">
      {/* AA balance */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">My Cash in Hand (USD)</p>
          <p className="text-xl font-bold font-mono tabular-nums">{formatUSD(usd)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">My Cash in Hand (SSP)</p>
          <p className="text-xl font-bold font-mono tabular-nums">{formatSSP(ssp)}</p>
        </div>
      </div>

      {pending.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
          {pending.length} pending submission{pending.length > 1 ? 's' : ''} awaiting confirmation.
        </div>
      )}

      {/* Tab switcher */}
      <div className="flex border-b border-border">
        {(['pending', 'history'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setView(t)}
            className={cn('pb-2 px-1 mr-4 text-sm font-medium border-b-2 -mb-px transition-colors',
              view === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {t === 'pending' ? `Pending (${pending.length})` : `History (${history.length})`}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            {view === 'pending' ? 'No pending submissions.' : 'No history yet.'}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>From</TableHead>
                <TableHead className="text-right">Expected USD</TableHead>
                <TableHead className="text-right">Submitted USD</TableHead>
                <TableHead className="text-right">Submitted SSP</TableHead>
                <TableHead>Status</TableHead>
                {view === 'pending' && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-muted-foreground">{formatDate(s.submission_date)}</TableCell>
                  <TableCell>{s.from_profile?.full_name || s.from_profile?.email || '—'}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatUSD(s.expected_usd)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatUSD(s.amount_usd)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatSSP(s.amount_ssp)}</TableCell>
                  <TableCell><Badge label={s.status} variant={statusVariant(s.status)} /></TableCell>
                  {view === 'pending' && (
                    <TableCell>
                      <Button size="sm" variant="outline" onClick={() => setConfirming(s)} className="h-7 text-xs">
                        Confirm
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {confirming && (
        <ConfirmReceiptModal submission={confirming} onClose={() => setConfirming(null)} />
      )}
    </div>
  )
}

function custodyPageSubtitle(
  effectiveRole: ReturnType<typeof effectiveAppRole>,
  isWM: boolean,
  isAA: boolean,
  canOrg: boolean,
  isLoading: boolean,
): string {
  if (isLoading && !effectiveRole) {
    return 'Loading your access…'
  }
  if (!effectiveRole) {
    return 'We could not load your role. Try refreshing the page or signing in again.'
  }
  if (isWM) {
    return 'Submit collected cash to the accounting team. Amounts leave your custody balance when you submit; an accounting assistant confirms receipt.'
  }
  if (isAA) {
    return 'Confirm cash received from wholesale managers. Pending submissions and history are below; an organization-wide custody snapshot is included for reference.'
  }
  if (canOrg) {
    return 'Organization-wide custody: who is holding cash (USD and SSP), totals, and recent handovers. Wholesale managers submit cash; accounting assistants confirm.'
  }
  return 'Cash custody workflows on this page are for wholesale managers (submit) and accounting assistants (confirm). If you need a different role, ask an administrator.'
}

export default function CustodyPage() {
  const { role, profile, isLoading, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const isWM = effectiveRole === 'wholesale_manager'
  const isAA = effectiveRole === 'accounting_assistant'
  const canOrg = canViewCustodyOrgOverview(effectiveRole)

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Cash Custody</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {custodyPageSubtitle(effectiveRole, isWM, isAA, canOrg, isLoading)}
        </p>
      </div>

      {isLoading && !effectiveRole ? (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : (
        <>
          {canOrg && (
            <section className="mb-8 space-y-3">
              <h2 className="text-sm font-semibold tracking-tight">Organization custody</h2>
              <CustodyOversightPanel />
            </section>
          )}

          {isWM && <SubmitTab />}
          {isAA && <ConfirmTab />}
        </>
      )}
    </div>
  )
}
