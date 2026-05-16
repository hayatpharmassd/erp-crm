import { useState, useEffect } from 'react'
import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useBankJournal } from '../../core/reports/useBankJournal'
import { useAccounts } from '../../core/accounts/useAccounts'
import { currentMonthLabel, formatDate } from '../../lib/utils'
import Spinner from '../../components/ui/Spinner'

const STORAGE_KEY = (month: string) => `bank_recon_cleared_${month}`

function loadCleared(month: string): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY(month))
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set()
  } catch { return new Set() }
}

function saveCleared(month: string, ids: Set<string>) {
  localStorage.setItem(STORAGE_KEY(month), JSON.stringify([...ids]))
}

function fmt(n: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

export default function BankReconciliationPage() {
  const [month, setMonth]             = useState(currentMonthLabel())
  const [statementBal, setStatementBal] = useState('')
  const [cleared, setCleared]         = useState<Set<string>>(() => loadCleared(currentMonthLabel()))

  const { data: accounts = [] }        = useAccounts()
  const { data: txns = [], isLoading } = useBankJournal(month)

  const bankAccount   = accounts.find(a => a.name === 'Bank Account (USD)' && a.is_system)
  const systemBalance = bankAccount?.balance ?? 0

  useEffect(() => {
    queueMicrotask(() => {
      setCleared(loadCleared(month))
    })
  }, [month])

  function toggle(id: string | null) {
    if (!id) return
    const next = new Set(cleared)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setCleared(next)
    saveCleared(month, next)
  }

  function clearAll() {
    const ids = new Set(txns.map(t => t.id).filter(Boolean) as string[])
    setCleared(ids)
    saveCleared(month, ids)
  }

  function clearNone() {
    setCleared(new Set())
    saveCleared(month, new Set())
  }

  function handleExport() {
    if (!txns.length) return
    const headers = ['Date', 'Description', 'Type', 'Debit', 'Credit', 'Cleared']
    const rows = txns.map((t) => [
      t.transaction_date ?? '',
      `"${(t.description ?? '').replace(/"/g, '""')}"`,
      t.source_type ?? '',
      t.debit ?? 0,
      t.credit ?? 0,
      t.id && cleared.has(t.id) ? 'Yes' : 'No',
    ].join(','))
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `bank-reconciliation-${month}.csv`; a.click()
    URL.revokeObjectURL(url)
  }

  const clearedBalance = txns
    .filter(t => t.id && cleared.has(t.id))
    .reduce((s, t) => s + (t.debit ?? 0) - (t.credit ?? 0), 0)

  const statementNum = parseFloat(statementBal) || 0
  const difference   = statementNum - systemBalance
  const absDiff      = Math.abs(difference)

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:mb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Bank Reconciliation</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Reconcile system Bank Account (USD) against your bank statement</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={handleExport} disabled={!txns.length}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" />Print
          </Button>
        </div>
      </div>

      {/* Controls */}
      <div className="mb-6 flex flex-wrap gap-4 items-end print:hidden">
        <div className="space-y-1.5">
          <Label>Period</Label>
          <Input type="month" value={month} onChange={e => setMonth(e.target.value)} className="w-auto" />
        </div>
        <div className="space-y-1.5">
          <Label>Bank Statement Balance (USD)</Label>
          <Input
            type="number"
            step="0.01"
            value={statementBal}
            onChange={e => setStatementBal(e.target.value)}
            placeholder="0.00"
            className="w-44"
          />
        </div>
      </div>

      {/* Summary panel */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">System</h2>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Book balance (Bank Account USD)</span>
            <span className="font-mono tabular-nums font-medium">{fmt(systemBalance)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Cleared items balance ({cleared.size} items)</span>
            <span className="font-mono tabular-nums font-medium text-muted-foreground">{fmt(clearedBalance)}</span>
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Bank Statement</h2>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Statement balance</span>
            <span className="font-mono tabular-nums font-medium">{statementBal ? fmt(statementNum) : '—'}</span>
          </div>
          <div className="border-t border-border pt-3 flex justify-between">
            <span className="text-sm font-semibold">Unreconciled difference</span>
            <span className={cn('font-mono tabular-nums text-sm font-bold', absDiff < 0.01 ? 'text-emerald-600' : 'text-destructive')}>
              {statementBal
                ? (absDiff < 0.01 ? 'Reconciled' : `${difference >= 0 ? '+' : ''}${fmt(difference)}`)
                : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Transaction list */}
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Transactions — {month}</h2>
        <div className="flex gap-2 print:hidden">
          <button onClick={clearAll} className="text-xs text-primary hover:underline">Select all</button>
          <span className="text-muted-foreground/40">|</span>
          <button onClick={clearNone} className="text-xs text-muted-foreground hover:underline">Clear all</button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : txns.length === 0 ? (
        <p className="text-sm text-muted-foreground">No bank account transactions this period.</p>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="print:hidden">Cleared</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Debit (in)</TableHead>
                <TableHead className="text-right">Credit (out)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {txns.map((t) => {
                const isCleared = t.id ? cleared.has(t.id) : false
                return (
                  <TableRow
                    key={t.id}
                    className={cn(isCleared && 'bg-emerald-50/50 dark:bg-emerald-900/10')}
                  >
                    <TableCell className="print:hidden">
                      <input
                        type="checkbox"
                        checked={isCleared}
                        onChange={() => toggle(t.id)}
                        className="rounded border-border"
                      />
                    </TableCell>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {t.transaction_date ? formatDate(t.transaction_date) : '—'}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate">{t.description}</TableCell>
                    <TableCell className="text-muted-foreground text-xs capitalize">{t.source_type}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-emerald-600">
                      {(t.debit ?? 0) > 0 ? fmt(t.debit ?? 0) : '—'}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-destructive">
                      {(t.credit ?? 0) > 0 ? fmt(t.credit ?? 0) : '—'}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
