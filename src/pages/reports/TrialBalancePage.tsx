import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useTrialBalance } from '../../core/reports/useTrialBalance'
import { auditExportCsv } from '../../lib/audit'
import Spinner from '../../components/ui/Spinner'

export default function TrialBalancePage() {
  const { data: rows = [], isLoading } = useTrialBalance()

  const totalDebits  = rows.reduce((s, r) => s + (r.total_debits  ?? 0), 0)
  const totalCredits = rows.reduce((s, r) => s + (r.total_credits ?? 0), 0)
  const balanced     = Math.abs(totalDebits - totalCredits) < 0.01

  function fmt(n: number | null | undefined, currency?: string | null) {
    if (n == null) return '—'
    const f = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
    return currency === 'SSP' ? `SSP ${f}` : `$${f}`
  }

  function handleExport() {
    auditExportCsv({
      filename: `trial-balance-${new Date().toISOString().split('T')[0]}.csv`,
      tableName: 'v_trial_balance',
      module: 'FIN',
      resourceLabel: 'Trial balance export',
      recordIds: rows.map((r) => r.name ?? `row-${rows.indexOf(r)}`),
      headers: ['Account', 'Type', 'Currency', 'Total Debits', 'Total Credits', 'Balance'],
      rows: rows.map(r => [r.name ?? '', r.type ?? '', r.currency ?? '', r.total_debits ?? 0, r.total_credits ?? 0, r.balance ?? 0]),
    })
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:mb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Trial Balance</h1>
          <p className="text-sm text-muted-foreground mt-0.5">All accounts — cumulative debits and credits from journal entries</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" />Print
          </Button>
        </div>
      </div>

      {!balanced && !isLoading && rows.length > 0 && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          ⚠ Trial balance does not balance — total debits ({fmt(totalDebits)}) ≠ total credits ({fmt(totalCredits)}). Difference: {fmt(Math.abs(totalDebits - totalCredits))}.
        </div>
      )}

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Currency</TableHead>
                  <TableHead className="text-right">Total Debits</TableHead>
                  <TableHead className="text-right">Total Credits</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-6">No journal entries yet.</TableCell>
                  </TableRow>
                )}
                {rows.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="capitalize text-muted-foreground">{r.type}</TableCell>
                    <TableCell className="text-muted-foreground">{r.currency}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{fmt(r.total_debits, r.currency)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{fmt(r.total_credits, r.currency)}</TableCell>
                    <TableCell className={cn('text-right font-mono tabular-nums font-medium', (r.balance ?? 0) < 0 && 'text-destructive')}>
                      {fmt(r.balance, r.currency)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="border-t-2 border-border bg-muted/30 px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-semibold text-muted-foreground">Totals</span>
              <div className="flex items-center gap-8">
                <span className={cn('font-mono tabular-nums text-sm font-semibold', !balanced && 'text-destructive')}>
                  ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(totalDebits)}
                </span>
                <span className={cn('font-mono tabular-nums text-sm font-semibold', !balanced && 'text-destructive')}>
                  ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(totalCredits)}
                </span>
                {balanced
                  ? <span className="text-xs font-medium text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-0.5 rounded-full">Balanced</span>
                  : <span className="text-xs font-medium text-destructive bg-destructive/10 px-2 py-0.5 rounded-full">Out of balance</span>
                }
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
