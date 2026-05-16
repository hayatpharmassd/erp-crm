import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { useAuth } from '../../hooks/useAuth'
import { useCustodyBalance } from '../../core/custody/useCustodyBalance'
import { useCustodySubmissions } from '../../core/custody/useCustodySubmissions'
import ConfirmReceiptModal from '../../core/custody/ConfirmReceiptModal'
import SSPExchangeModal from '../../core/custody/SSPExchangeModal'
import NewExpenseModal from '../../modules/expenses/NewExpenseModal'
import NewDueCollectionModal from '../../core/collections/NewDueCollectionModal'
import RecordPaymentModal from '../../modules/invoices/RecordPaymentModal'
import { supabase } from '../../lib/supabase'
import { formatUSD, formatSSP, formatDate, todayISO } from '../../lib/utils'
import type { CustodySubmissionRow } from '../../core/custody/useCustodySubmissions'

export default function AADashboard() {
  const { user, profile } = useAuth()
  const { usd, ssp }      = useCustodyBalance(user?.id)

  const [confirmSub,     setConfirmSub]     = useState<CustodySubmissionRow | null>(null)
  const [showExchange,   setShowExchange]   = useState(false)
  const [showExpense,    setShowExpense]    = useState(false)
  const [showDue,        setShowDue]        = useState(false)
  const [showInvPayment, setShowInvPayment] = useState(false)

  const { data: allSubs = [] } = useCustodySubmissions()
  const pendingSubs   = allSubs.filter((s) => s.status === 'pending')
  const discrepancies = allSubs.filter((s) => s.status === 'discrepancy')

  const { data: todayExpenses = [] } = useQuery({
    queryKey: ['expenses_today_aa'],
    queryFn: async () => {
      const { data } = await supabase
        .from('expenses')
        .select('id, description, amount, currency, category, created_at')
        .eq('date', todayISO())
        .order('created_at', { ascending: false })
      return data ?? []
    },
  })

  const { data: todayCollections = [] } = useQuery({
    queryKey: ['collections_today_aa'],
    queryFn: async () => {
      const { data } = await supabase
        .from('daily_collections')
        .select('id, net_sales_usd, submitted_usd, status')
        .eq('date', todayISO())
        .is('deleted_at', null)
      return data ?? []
    },
  })

  const { data: last5Expenses = [] } = useQuery({
    queryKey: ['expenses_last5_aa'],
    queryFn: async () => {
      const { data } = await supabase
        .from('expenses')
        .select('id, description, amount, currency, date, category')
        .order('created_at', { ascending: false })
        .limit(5)
      return data ?? []
    },
  })

  const { data: last5Cashbook = [] } = useQuery({
    queryKey: ['cashbook_last5_aa'],
    queryFn: async () => {
      const { data } = await supabase
        .from('cashbook_entries')
        .select('id, ledger_type, description, amount_in, amount_out, date')
        .order('created_at', { ascending: false })
        .limit(5)
      return data ?? []
    },
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Welcome, {profile?.full_name || profile?.email}</p>
      </div>

      {/* Top Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">USD in Hand</p>
          <p className="mt-1 text-xl font-semibold text-primary">{formatUSD(usd)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">SSP in Hand</p>
          <p className="mt-1 text-xl font-semibold text-primary">{formatSSP(ssp)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Pending</p>
          <p className={`mt-1 text-xl font-semibold ${pendingSubs.length > 0 ? 'text-amber-600' : 'text-muted-foreground'}`}>
            {pendingSubs.length}
          </p>
          <p className="text-xs text-muted-foreground">confirmations</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Discrepancies</p>
          <p className={`mt-1 text-xl font-semibold ${discrepancies.length > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
            {discrepancies.length}
          </p>
          <p className="text-xs text-muted-foreground">unresolved</p>
        </div>
      </div>

      {/* Quick Actions */}
      <section>
        <h2 className="mb-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Quick Actions</h2>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={pendingSubs.length === 0}
            onClick={() => pendingSubs[0] && setConfirmSub(pendingSubs[0])}
          >
            Confirm Receipt
            {pendingSubs.length > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-xs font-bold text-white">
                {pendingSubs.length}
              </span>
            )}
          </Button>
          <Button variant="outline" onClick={() => setShowExpense(true)}>Record Expense</Button>
          <Button variant="outline" onClick={() => setShowDue(true)}>Record Due Collection</Button>
          <Button variant="outline" onClick={() => setShowInvPayment(true)}>Record Invoice Payment</Button>
          <Button variant="outline" onClick={() => setShowExchange(true)}>SSP Exchange</Button>
        </div>
      </section>

      {/* Middle Two Columns */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Pending from WM */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">
            Pending from WM
            {pendingSubs.length > 0 && (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700">
                {pendingSubs.length}
              </span>
            )}
          </h2>
          {pendingSubs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending submissions.</p>
          ) : (
            <div className="space-y-2">
              {pendingSubs.slice(0, 5).map((s) => (
                <div key={s.id} className="flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium">{s.from_profile?.full_name || 'WM'}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(s.submission_date)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums">{formatUSD(s.amount_usd)}</span>
                    <Button size="sm" onClick={() => setConfirmSub(s)}>Confirm</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Today's Activity */}
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Today's Activity</h2>
          {todayExpenses.length === 0 && todayCollections.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing recorded today.</p>
          ) : (
            <div className="space-y-3">
              {todayCollections.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Collections</p>
                  {todayCollections.map((c) => (
                    <div key={c.id} className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Net Sales</span>
                      <span className="font-mono tabular-nums">{formatUSD(c.net_sales_usd)}</span>
                    </div>
                  ))}
                </div>
              )}
              {todayExpenses.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Expenses</p>
                  {todayExpenses.slice(0, 4).map((e) => (
                    <div key={e.id} className="flex justify-between text-sm">
                      <span className="text-muted-foreground truncate max-w-[160px]">{e.description}</span>
                      <span className="font-mono tabular-nums">
                        {e.currency === 'SSP' ? formatSSP(e.amount) : formatUSD(e.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom: Last 5 expenses + cashbook */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Last 5 Expenses</h2>
          {last5Expenses.length === 0 ? (
            <p className="text-sm text-muted-foreground">No expenses recorded.</p>
          ) : (
            <div className="space-y-2">
              {last5Expenses.map((e) => (
                <div key={e.id} className="flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium truncate max-w-[160px]">{e.description}</p>
                    <p className="text-xs text-muted-foreground">{e.category ?? 'General'} · {formatDate(e.date)}</p>
                  </div>
                  <span className="font-mono tabular-nums">
                    {e.currency === 'SSP' ? formatSSP(e.amount) : formatUSD(e.amount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h2 className="mb-3 text-sm font-semibold">Cashbook (last 5)</h2>
          {last5Cashbook.length === 0 ? (
            <p className="text-sm text-muted-foreground">No entries.</p>
          ) : (
            <div className="space-y-2">
              {last5Cashbook.map((e) => (
                <div key={e.id} className="flex items-center justify-between text-sm">
                  <div>
                    <p className="font-medium truncate max-w-[160px]">{e.description}</p>
                    <p className="text-xs text-muted-foreground capitalize">{e.ledger_type.replace('_', ' ')} · {formatDate(e.date)}</p>
                  </div>
                  <div className="text-right">
                    {e.amount_in > 0 && <p className="font-mono tabular-nums text-emerald-600 text-xs">+{e.amount_in.toFixed(2)}</p>}
                    {e.amount_out > 0 && <p className="font-mono tabular-nums text-destructive text-xs">-{e.amount_out.toFixed(2)}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {confirmSub     && <ConfirmReceiptModal submission={confirmSub} onClose={() => setConfirmSub(null)} />}
      {showExchange   && <SSPExchangeModal onClose={() => setShowExchange(false)} />}
      {showExpense    && <NewExpenseModal  onClose={() => setShowExpense(false)} />}
      {showDue        && <NewDueCollectionModal onClose={() => setShowDue(false)} />}
      {showInvPayment && <RecordPaymentModal onClose={() => setShowInvPayment(false)} />}
    </div>
  )
}
