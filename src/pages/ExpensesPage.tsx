import { useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Plus, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useExpenses } from '../modules/expenses/useExpenses'
import ExpensesTable from '../modules/expenses/ExpensesTable'
import NewExpenseModal from '../modules/expenses/NewExpenseModal'
import CreateExpenseAccountCard from '../modules/expenses/CreateExpenseAccountCard'
import MarkExpenseClaimPaidModal from '../modules/expenses/MarkExpenseClaimPaidModal'
import ApproveExpenseClaimModal from '../modules/expenses/ApproveExpenseClaimModal'
import {
  canSubmitExpenseClaim,
  canApproveExpenses,
  canPayExpenseClaims,
  isExpenseClaimSubmitterOnly,
} from '../modules/expenses/expenseClaimAccess'
import PettyCashTab from '../modules/expenses/PettyCashTab'
import ConfirmModal from '../components/ui/ConfirmModal'
import StatCard from '../components/ui/StatCard'
import Pagination from '../components/ui/Pagination'
import { useAuth } from '../hooks/useAuth'
import { useForexStore } from '../store/useForexStore'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { writeAuditLog } from '../lib/auditLog'
import { computeAndInsertCashbookEntry } from '../modules/cashbook/useAddCashbookEntry'
import { formatUSD, formatSSP, cn } from '../lib/utils'
import { auditExportCsv } from '../lib/audit'
import type { Expense } from '../modules/expenses/useExpenses'
const PAGE_SIZE = 25
type Tab = 'expenses' | 'petty_cash'

export default function ExpensesPage() {
  const [tab, setTab] = useState<Tab>('expenses')
  const [newExpenseVariant, setNewExpenseVariant] = useState<false | 'direct' | 'claim'>(false)
  const [editRow, setEditRow] = useState<Expense | null>(null)
  const [payClaimRow, setPayClaimRow] = useState<Expense | null>(null)
  const [approveClaimRow, setApproveClaimRow] = useState<Expense | null>(null)
  const [rejectingRow, setRejectingRow] = useState<Expense | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [deletingRow, setDeletingRow] = useState<Expense | null>(null)
  const [page, setPage] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const { can, role, user } = useAuth()
  const forexRate = useForexStore((s) => s.forexRate)

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(0) }, 300)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    function handler() {
      if (tab === 'expenses' && can('accounting_assistant')) setNewExpenseVariant('direct')
    }
    document.addEventListener('app:shortcut:new', handler)
    return () => document.removeEventListener('app:shortcut:new', handler)
  }, [tab, can])

  const { data: result, isLoading } = useExpenses({ page, pageSize: PAGE_SIZE, search })
  const rows = result?.data ?? []
  const total = result?.total ?? 0

  const totalUSD = rows.filter((e) => e.currency === 'USD').reduce((s, e) => s + e.amount, 0)
  const totalSSP = rows.filter((e) => e.currency === 'SSP').reduce((s, e) => s + e.amount, 0)
  const totalUSDEquiv = totalUSD + (forexRate ? totalSSP / forexRate : 0)

  const canApprove = canApproveExpenses(role)
  const isAdmin = role === 'admin'
  const canPayClaim = canPayExpenseClaims(role)
  const staffClaimsOnly = isExpenseClaimSubmitterOnly(role)

  const approveMutation = useMutation({
    mutationFn: async (expense: Expense) => {
      const { error } = await supabase
        .from('expenses')
        .update({
          status: 'approved',
          approved_at: new Date().toISOString(),
          approved_by: user?.id ?? null,
        })
        .eq('id', expense.id)
      if (error) throw error

      const isClaim = expense.entry_kind === 'claim'
      const wasPending = expense.status === 'pending_approval'
      if (!isClaim && wasPending) {
        try {
          const ledgerType = expense.currency === 'USD' ? 'cash_usd' : 'cash_ssp'
          await computeAndInsertCashbookEntry({
            ledger_type: ledgerType,
            date: expense.date,
            description: `Expense: ${expense.description}`,
            amount_in: 0,
            amount_out: expense.amount,
            forex_rate_used: expense.currency === 'SSP' ? (forexRate ?? null) : null,
            source: 'expense',
            source_id: expense.id,
            created_by: user?.id ?? null,
          })
        } catch {
          /* best-effort */
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      toast.success('Expense approved.')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: async (expense: Expense) => {
      const { data, error } = await supabase.from('expenses').update({ deleted_at: new Date().toISOString(), deleted_by: user?.id }).eq('id', expense.id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
      await writeAuditLog('expenses', expense.id, 'DELETE', expense as unknown as Record<string, unknown>, null, user?.id ?? null)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      setDeletingRow(null)
      toast.success('Expense removed.')
    },
  })

  const rejectMutation = useMutation({
    mutationFn: async ({ expense, reason }: { expense: Expense; reason: string }) => {
      const { error } = await supabase.from('expenses').update({ status: 'rejected', notes: reason || null }).eq('id', expense.id)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      setRejectingRow(null)
      setRejectReason('')
      toast.success('Expense rejected.')
    },
  })

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">{staffClaimsOnly ? 'Expense claims' : 'Expenses'}</h1>
        <div className="flex flex-wrap gap-2">
          {tab === 'expenses' && !staffClaimsOnly && (
            <Button variant="outline" size="sm" disabled={!rows.length}
              onClick={() => auditExportCsv({
                filename: 'expenses.csv',
                tableName: 'expenses',
                module: 'FIN',
                resourceLabel: 'Expenses export',
                recordIds: rows.map((r) => r.id),
                headers: ['Date', 'Description', 'Category', 'Amount', 'Currency', 'Status', 'Kind'],
                rows: rows.map((r) => [r.date, r.description, r.category ?? '', r.amount, r.currency, r.status, r.entry_kind ?? 'direct']),
              })}>
              <Download className="w-4 h-4 mr-1.5" />Export CSV
            </Button>
          )}
          {tab === 'expenses' && can('accounting_assistant') && (
            <Button size="sm" onClick={() => setNewExpenseVariant('direct')}>
              <Plus className="w-4 h-4 mr-1.5" />New expense
            </Button>
          )}
          {tab === 'expenses' && canSubmitExpenseClaim(role) && (
            <Button size="sm" variant="secondary" onClick={() => setNewExpenseVariant('claim')}>
              <FileText className="w-4 h-4 mr-1.5" />Expense claim
            </Button>
          )}
        </div>
      </div>

      {!staffClaimsOnly && (
        <div className="flex border-b border-border mb-6 gap-0">
          {(['expenses', 'petty_cash'] as Tab[]).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={cn('px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
                tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {t === 'expenses' ? 'Expenses' : 'Petty Cash'}
            </button>
          ))}
        </div>
      )}

      {!staffClaimsOnly && tab === 'petty_cash' ? (
        <PettyCashTab />
      ) : (
        <>
          {!staffClaimsOnly && (can('accountant') || role === 'accounting_assistant') && <CreateExpenseAccountCard />}

          {!staffClaimsOnly && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              <StatCard label="Total USD" value={formatUSD(totalUSD)} />
              <StatCard label="Total SSP" value={formatSSP(totalSSP)} />
              <StatCard label="Total (USD equiv.)" value={formatUSD(totalUSDEquiv)} sub={forexRate ? undefined : 'Set forex rate for accurate conversion'} />
            </div>
          )}

          <div className="mb-4">
            <Input
              type="search"
              placeholder="Search description or category…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full sm:w-72"
            />
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <ExpensesTable
              rows={rows}
              isLoading={isLoading}
              onEdit={can('accounting_assistant') ? (r) => setEditRow(r) : undefined}
              onDelete={isAdmin ? (r) => setDeletingRow(r) : undefined}
              onApprove={canApprove ? (r) => {
                if (r.entry_kind === 'claim' && r.status === 'pending_approval') {
                  setApproveClaimRow(r)
                } else {
                  approveMutation.mutate(r)
                }
              } : undefined}
              onReject={canApprove ? (r) => { setRejectingRow(r); setRejectReason('') } : undefined}
              onPayClaim={canPayClaim ? (r) => setPayClaimRow(r) : undefined}
            />
          </div>

          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

          {newExpenseVariant === 'direct' && (
            <NewExpenseModal variant="direct" onClose={() => setNewExpenseVariant(false)} />
          )}
          {newExpenseVariant === 'claim' && (
            <NewExpenseModal variant="claim" onClose={() => setNewExpenseVariant(false)} />
          )}
          {editRow && <NewExpenseModal initialData={editRow} onClose={() => setEditRow(null)} />}
          {payClaimRow && (
            <MarkExpenseClaimPaidModal expense={payClaimRow} onClose={() => setPayClaimRow(null)} />
          )}
          {approveClaimRow && (
            <ApproveExpenseClaimModal expense={approveClaimRow} onClose={() => setApproveClaimRow(null)} />
          )}

          {deletingRow && (
            <ConfirmModal
              title="Delete Expense"
              confirmLabel="Delete"
              variant="danger"
              isPending={deleteMutation.isPending}
              error={deleteMutation.error?.message}
              onConfirm={() => deleteMutation.mutate(deletingRow)}
              onCancel={() => setDeletingRow(null)}
            >
              Delete <strong>{deletingRow.description}</strong>? This action is logged.
            </ConfirmModal>
          )}

          {rejectingRow && (
            <ConfirmModal
              title="Reject Expense"
              confirmLabel="Reject"
              variant="warning"
              isPending={rejectMutation.isPending}
              onConfirm={() => rejectMutation.mutate({ expense: rejectingRow, reason: rejectReason })}
              onCancel={() => { setRejectingRow(null); setRejectReason('') }}
            >
              <p className="mb-3">Rejecting: <strong>{rejectingRow.description}</strong></p>
              <Textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejection (optional)"
                rows={3}
              />
            </ConfirmModal>
          )}
        </>
      )}
    </div>
  )
}
