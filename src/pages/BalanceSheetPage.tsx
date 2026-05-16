import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useAccounts } from '../core/accounts/useAccounts'
import { useForexStore } from '../store/useForexStore'
import { formatUSD, formatCurrency } from '../lib/utils'
import Spinner from '../components/ui/Spinner'
import type { Account } from '../types'

function exportCSV(accounts: Account[], forexRate: number | null) {
  const rows = accounts.map((a) => {
    const usdEquiv = a.currency === 'USD' ? a.balance : (forexRate ? a.balance / forexRate : 0)
    return [a.type, a.name, a.currency, a.balance, usdEquiv.toFixed(2)].join(',')
  })
  const csv = ['Type,Account,Currency,Balance,USD Equiv.', ...rows].join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'balance-sheet.csv'; a.click()
  URL.revokeObjectURL(url)
}

type AccountGroup = 'asset' | 'liability' | 'equity'

function toUSD(account: Account, forexRate: number | null): number {
  if (account.currency === 'USD') return account.balance
  return forexRate ? account.balance / forexRate : 0
}

function GroupTable({ title, accounts, forexRate, accentCls }: {
  title: string
  accounts: Account[]
  forexRate: number | null
  accentCls: string
}) {
  const total = accounts.reduce((sum, a) => sum + toUSD(a, forexRate), 0)
  return (
    <div className="mb-6">
      <h2 className={cn('mb-2 text-[10px] font-semibold uppercase tracking-widest', accentCls)}>{title}</h2>
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead className="text-right">USD Equiv.</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-center text-muted-foreground py-3">No accounts</TableCell>
              </TableRow>
            )}
            {accounts.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.name}</TableCell>
                <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                  {formatCurrency(a.balance, a.currency)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {formatUSD(toUSD(a, forexRate))}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="border-t border-border bg-muted/30 px-4 py-2 flex items-center justify-between">
          <span className="text-sm font-semibold text-muted-foreground">Total {title}</span>
          <span className="font-mono tabular-nums text-sm font-semibold">{formatUSD(total)}</span>
        </div>
      </div>
    </div>
  )
}

export default function BalanceSheetPage() {
  const { data: accounts = [], isLoading } = useAccounts()
  const forexRate = useForexStore((s) => s.forexRate)

  const groups: Record<AccountGroup, Account[]> = { asset: [], liability: [], equity: [] }
  for (const a of accounts) {
    if (a.type === 'asset' || a.type === 'liability' || a.type === 'equity') {
      groups[a.type].push(a)
    }
  }

  const totalAssets      = groups.asset.reduce((s, a) => s + toUSD(a, forexRate), 0)
  const totalLiabilities = groups.liability.reduce((s, a) => s + toUSD(a, forexRate), 0)
  const totalEquity      = groups.equity.reduce((s, a) => s + toUSD(a, forexRate), 0)
  const netEquity        = totalAssets - totalLiabilities

  if (isLoading) return <div className="flex justify-center py-16"><Spinner size="lg" /></div>

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:mb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Balance Sheet</h1>
        <div className="flex gap-2 items-center print:hidden">
          {!forexRate && (
            <span className="rounded-md bg-amber-50 dark:bg-amber-900/20 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
              Set forex rate for accurate SSP conversion
            </span>
          )}
          <Button variant="outline" size="sm" disabled={!accounts.length} onClick={() => exportCSV(accounts, forexRate)}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" />Print
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-primary uppercase tracking-widest mb-1">Total Assets</p>
          <p className="text-xl font-bold text-primary">{formatUSD(totalAssets)}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-destructive uppercase tracking-widest mb-1">Total Liabilities</p>
          <p className="text-xl font-bold text-destructive">{formatUSD(totalLiabilities)}</p>
        </div>
        <div className={cn('rounded-xl border p-4', netEquity >= 0
          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20'
          : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20'
        )}>
          <p className={cn('text-[10px] font-semibold uppercase tracking-widest mb-1', netEquity >= 0 ? 'text-emerald-600' : 'text-amber-600')}>
            Net Equity (Assets − Liabilities)
          </p>
          <p className={cn('text-xl font-bold', netEquity >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300')}>
            {formatUSD(netEquity)}
          </p>
        </div>
      </div>

      <GroupTable title="Assets"      accounts={groups.asset}     forexRate={forexRate} accentCls="text-primary" />
      <GroupTable title="Liabilities" accounts={groups.liability} forexRate={forexRate} accentCls="text-destructive" />
      <GroupTable title="Equity"      accounts={groups.equity}    forexRate={forexRate} accentCls="text-purple-600" />

      <div className="mt-4 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold">Equity (book accounts)</span>
          <span className="font-mono tabular-nums text-sm font-semibold">{formatUSD(totalEquity)}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">Equity accounts only — excludes derived net equity above</p>
      </div>
    </div>
  )
}
