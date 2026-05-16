import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '../../hooks/useAuth'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useMonthlyReconciliation } from '../../modules/cashbook/useMonthlyReconciliation'
import { useCustodySubmissions } from '../../core/custody/useCustodySubmissions'
import CorrectionModal from '../../core/cashbook/CorrectionModal'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { formatUSD, formatCurrency, currentMonthLabel } from '../../lib/utils'
import { useCustomers } from '../../modules/invoices/useCustomers'
import { useForexStore } from '../../store/useForexStore'
import { computeAndInsertCashbookEntry } from '../../modules/cashbook/useAddCashbookEntry'
import ApproveExpenseClaimModal from '../../modules/expenses/ApproveExpenseClaimModal'
import type { Expense } from '../../modules/expenses/useExpenses'
import type { CashbookEntry } from '../../types'

interface PendingExpenseRow {
  id: string
  description: string | null
  amount: number
  currency: string
  date: string
  submitted_by: string | null
  entry_kind: string | null
  status: string
}

export default function AccountantDashboard() {
  const { profile, user } = useAuth()
  const forexRate   = useForexStore((s) => s.forexRate)
  const { data: accounts = [] }       = useAccounts()
  const { data: reconciliation = [] } = useMonthlyReconciliation()
  const { data: discrepancies = [] }  = useCustodySubmissions('discrepancy')

  const [correctionEntry, setCorrectionEntry] = useState<CashbookEntry | null>(null)
  const [loadingEntryId,  setLoadingEntryId]  = useState<string | null>(null)
  const [approveClaimExpense, setApproveClaimExpense] = useState<Expense | null>(null)

  const { data: pendingExpenses = [] } = useQuery({
    queryKey: ['pending_expenses_accountant'],
    queryFn: async (): Promise<PendingExpenseRow[]> => {
      const { data } = await supabase
        .from('expenses')
        .select('id, description, amount, currency, date, submitted_by, entry_kind, status')
        .eq('status', 'pending_approval')
        .order('created_at', { ascending: true })
        .limit(10)
      return (data ?? []) as PendingExpenseRow[]
    },
  })

  const approveMutation = useMutation({
    mutationFn: async (row: PendingExpenseRow) => {
      const { error } = await supabase
        .from('expenses')
        .update({
          status: 'approved',
          approved_at: new Date().toISOString(),
          approved_by: profile?.id ?? null,
        })
        .eq('id', row.id)
      if (error) throw error

      if (row.entry_kind !== 'claim') {
        try {
          const ledgerType = row.currency === 'SSP' ? 'cash_ssp' : 'cash_usd'
          await computeAndInsertCashbookEntry({
            ledger_type: ledgerType,
            date: row.date,
            description: `Expense: ${row.description ?? ''}`,
            amount_in: 0,
            amount_out: row.amount,
            forex_rate_used: row.currency === 'SSP' ? (forexRate ?? null) : null,
            source: 'expense',
            source_id: row.id,
            created_by: user?.id ?? null,
          })
        } catch {
          /* best-effort */
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pending_expenses_accountant'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      toast.success('Expense approved.')
    },
  })

  const { data: customers = [] } = useCustomers()
  const totalReceivables = customers.reduce((s, c) => s + c.total_outstanding, 0)
  const openInvoiceCount = customers.reduce((s, c) => s + c.open_invoices, 0)

  const totalAssets = accounts
    .filter((a) => a.type === 'asset')
    .reduce((s, a) => s + (a.currency === 'USD' ? a.balance : (forexRate ? a.balance / forexRate : 0)), 0)

  const totalLiabilities = accounts
    .filter((a) => a.type === 'liability')
    .reduce((s, a) => s + (a.currency === 'USD' ? a.balance : (forexRate ? a.balance / forexRate : 0)), 0)

  const thisMonth = currentMonthLabel()
  const thisReconciliation = reconciliation.find((r) => r.month === thisMonth)

  async function openCorrection(submissionId: string) {
    setLoadingEntryId(submissionId)
    try {
      const { data } = await supabase
        .from('cashbook_entries')
        .select('*')
        .eq('source', 'custody')
        .eq('source_id', submissionId)
        .order('created_at', { ascending: false })
        .limit(1)
        .single()
      if (data) setCorrectionEntry(data as CashbookEntry)
    } finally {
      setLoadingEntryId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Welcome, {profile?.full_name || profile?.email}</p>
      </div>

      {/* Company Overview */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Company Overview</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Total Assets</p>
            <p className="mt-1 text-xl font-semibold text-primary">{formatUSD(totalAssets)}</p>
            <p className="text-xs text-muted-foreground">USD equiv.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Total Liabilities</p>
            <p className="mt-1 text-xl font-semibold text-destructive">{formatUSD(totalLiabilities)}</p>
            <p className="text-xs text-muted-foreground">USD equiv.</p>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 col-span-2 sm:col-span-1">
            <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Net Equity</p>
            <p className={`mt-1 text-xl font-semibold ${totalAssets - totalLiabilities >= 0 ? 'text-emerald-600' : 'text-destructive'}`}>
              {formatUSD(totalAssets - totalLiabilities)}
            </p>
            <p className="text-xs text-muted-foreground">USD equiv.</p>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 col-span-2 sm:col-span-3">
            <p className="text-[10px] font-semibold text-amber-600 uppercase tracking-widest">Total Receivables Outstanding</p>
            <p className="mt-1 text-xl font-semibold text-amber-700">{formatUSD(totalReceivables)}</p>
            <p className="text-xs text-amber-500">{openInvoiceCount} open invoice{openInvoiceCount !== 1 ? 's' : ''}</p>
          </div>
        </div>
        {thisReconciliation && (
          <div className="mt-3 rounded-xl border border-border bg-card p-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">USD Received</p>
              <p className="font-mono tabular-nums font-medium">{formatUSD(thisReconciliation.total_usd_received ?? 0)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">USD Paid Out</p>
              <p className="font-mono tabular-nums font-medium">{formatUSD(thisReconciliation.total_usd_paid_out ?? 0)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">SSP Converted</p>
              <p className="font-mono tabular-nums font-medium">{formatUSD(thisReconciliation.ssp_converted_to_usd ?? 0)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Variance</p>
              <p className={`font-mono tabular-nums font-semibold ${(thisReconciliation.variance ?? 0) === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                {formatUSD(thisReconciliation.variance ?? 0)}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Discrepancy Alerts */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold">
          Discrepancy Alerts
          {discrepancies.length > 0 && (
            <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs text-destructive">
              {discrepancies.length}
            </span>
          )}
        </h2>
        {discrepancies.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-3">
            <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" />
            <p className="text-sm text-emerald-700 font-medium">No discrepancies</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {discrepancies.map((s) => (
              <div key={s.id} className="flex items-start justify-between text-sm gap-2 rounded-lg border border-destructive/20 bg-destructive/5 p-3">
                <div className="min-w-0">
                  <p className="font-medium truncate">
                    {s.from_profile?.full_name || 'WM'} → {s.to_profile?.full_name || 'AA'}
                  </p>
                  <p className="text-xs text-muted-foreground">{s.submission_date}</p>
                  {s.discrepancy_note && (
                    <p className="text-xs text-destructive truncate max-w-[200px]">{s.discrepancy_note}</p>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="shrink-0 text-amber-700 border-amber-200 hover:bg-amber-50"
                  disabled={loadingEntryId === s.id}
                  onClick={() => openCorrection(s.id)}
                >
                  {loadingEntryId === s.id ? '…' : 'Correct'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pending Expense Approvals */}
      {pendingExpenses.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="mb-3 text-sm font-semibold text-amber-800">
            Pending Expense Approvals
            <span className="ml-2 rounded-full bg-amber-200 px-2 py-0.5 text-xs text-amber-800">
              {pendingExpenses.length}
            </span>
          </h2>
          <div className="space-y-2">
            {pendingExpenses.map((e) => (
              <div key={e.id} className="flex items-center justify-between gap-3 rounded-lg bg-card border border-border px-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium truncate">{e.description}</p>
                  <p className="text-xs text-muted-foreground">{e.date} · {formatCurrency(e.amount, e.currency)}</p>
                </div>
                <Button
                  size="sm"
                  disabled={approveMutation.isPending}
                  onClick={() => {
                    if (e.entry_kind === 'claim') {
                      setApproveClaimExpense(e as Expense)
                    } else {
                      approveMutation.mutate(e)
                    }
                  }}
                >
                  Approve
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom: Reconciliation Summary + Quick Links */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">This Month — {thisMonth}</h2>
          {thisReconciliation ? (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Cash In (USD)</span>
                <span className="font-mono tabular-nums">{formatUSD(thisReconciliation.total_usd_received ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Cash Out (USD)</span>
                <span className="font-mono tabular-nums">{formatUSD(thisReconciliation.total_usd_paid_out ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">SSP Cash In</span>
                <span className="font-mono tabular-nums">{(thisReconciliation.total_ssp_received ?? 0).toLocaleString()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">SSP Cash Out</span>
                <span className="font-mono tabular-nums">{(thisReconciliation.total_ssp_paid_out ?? 0).toLocaleString()}</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No data for this month yet.</p>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Quick Links</h2>
          <div className="space-y-2">
            {[
              { label: 'Balance Sheet',      path: '/reports/balance-sheet' },
              { label: 'Reconciliation',     path: '/reports/reconciliation' },
              { label: 'Cashbook Ledger',    path: '/cashbook' },
              { label: 'Discrepancy Report', path: '/reports/discrepancy' },
            ].map((link) => (
              <Link
                key={link.path}
                to={link.path}
                className="block rounded-lg border border-border px-3 py-2 text-sm font-medium text-primary hover:bg-muted/40 transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {correctionEntry && (
        <CorrectionModal entry={correctionEntry} onClose={() => setCorrectionEntry(null)} />
      )}

      {approveClaimExpense && (
        <ApproveExpenseClaimModal
          expense={approveClaimExpense}
          onClose={() => setApproveClaimExpense(null)}
        />
      )}
    </div>
  )
}
