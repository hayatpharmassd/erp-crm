import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { usePLDetail } from '../../core/reports/useProfitAndLoss'
import { supabase } from '../../lib/supabase'
import { currentMonthLabel, prevMonthLabel } from '../../lib/utils'
import { auditExportCsv } from '../../lib/audit'
import Spinner from '../../components/ui/Spinner'
import type { PlDetailRow } from '../../types'

function fmtN(n: number, currency?: string | null) {
  const f = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)
  return currency === 'SSP' ? `SSP ${f}` : `$${f}`
}

function Section({ title, rows, accentCls, valueKey }: {
  title: string
  rows: PlDetailRow[]
  accentCls: string
  valueKey: 'total_credits' | 'total_debits'
}) {
  const total = rows.reduce((s, r) => s + (r[valueKey] ?? 0), 0)
  return (
    <div className="mb-6">
      <h2 className={cn('mb-2 text-[10px] font-semibold uppercase tracking-widest', accentCls)}>{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground px-1">No entries this period.</p>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <Table>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>{r.account_name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.currency}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {fmtN(r[valueKey] ?? 0, r.currency)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="border-t border-border bg-muted/30 px-4 py-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-muted-foreground">Total {title}</span>
            <span className="font-mono tabular-nums text-sm font-semibold">
              ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(total)}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default function ProfitAndLossPage() {
  const [month, setMonth]     = useState(currentMonthLabel())
  const [compare, setCompare] = useState(false)
  const prev = prevMonthLabel(month)

  const { data: rows = [],     isLoading }      = usePLDetail(month)
  const { data: prevRows = [], isLoading: lprev } = usePLDetail(compare ? prev : '')

  const { data: manualCount = 0 } = useQuery({
    queryKey: ['manual_journal_count', month],
    queryFn: async (): Promise<number> => {
      const from = `${month}-01`
      const to   = `${month}-31`
      const { count, error } = await supabase
        .from('journal_entries')
        .select('id', { count: 'exact', head: true })
        .in('source_type', ['manual_journal', 'opening_balance', 'adjustment'])
        .gte('transaction_date', from)
        .lte('transaction_date', to)
      if (error) return 0
      return count ?? 0
    },
  })

  const revenue   = rows.filter(r => r.account_type === 'revenue')
  const expenses  = rows.filter(r => r.account_type === 'expense')
  const totalRev  = revenue.reduce((s, r)  => s + (r.total_credits ?? 0), 0)
  const totalExp  = expenses.reduce((s, r) => s + (r.total_debits  ?? 0), 0)
  const netProfit = totalRev - totalExp

  const prevRev = prevRows.filter(r => r.account_type === 'revenue').reduce((s, r) => s + (r.total_credits ?? 0), 0)
  const prevExp = prevRows.filter(r => r.account_type === 'expense').reduce((s, r) => s + (r.total_debits  ?? 0), 0)
  const prevNet = prevRev - prevExp

  function handleExport() {
    const headers: string[] = compare
      ? ['Account', 'Type', 'Currency', `${month} Amount`, `${prev} Amount`]
      : ['Account', 'Type', 'Currency', 'Amount']
    const allRows = [
      ...revenue.map(r => {
        const pv = prevRows.find(p => p.account_id === r.account_id)
        return compare
          ? [r.account_name ?? '', 'Revenue', r.currency ?? '', r.total_credits ?? 0, pv?.total_credits ?? 0]
          : [r.account_name ?? '', 'Revenue', r.currency ?? '', r.total_credits ?? 0]
      }),
      ...expenses.map(r => {
        const pv = prevRows.find(p => p.account_id === r.account_id)
        return compare
          ? [r.account_name ?? '', 'Expense', r.currency ?? '', r.total_debits ?? 0, pv?.total_debits ?? 0]
          : [r.account_name ?? '', 'Expense', r.currency ?? '', r.total_debits ?? 0]
      }),
    ]
    auditExportCsv({
      filename: `income-statement-${month}.csv`,
      tableName: 'v_income_statement',
      module: 'FIN',
      resourceLabel: `Income statement ${month}`,
      recordIds: [...revenue, ...expenses].map((r) => String(r.account_id ?? r.account_name ?? 'unknown')),
      headers,
      rows: allRows,
    })
  }

  return (
    <div>
      {manualCount > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 px-4 py-2.5 text-sm text-amber-800 dark:text-amber-300">
          <Info className="w-4 h-4 shrink-0" />
          This period includes <strong className="mx-1">{manualCount}</strong> manual journal {manualCount === 1 ? 'entry' : 'entries'}.
          <a href="/reports/manual-journal" className="ml-1 underline hover:no-underline">View</a>
        </div>
      )}

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:mb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Income Statement / P&amp;L</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Revenue, expenses, and net profit for the selected period</p>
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

      <div className="mb-6 flex flex-wrap gap-4 items-end print:hidden">
        <div className="space-y-1.5">
          <Label>Period</Label>
          <Input type="month" value={month} onChange={e => setMonth(e.target.value)} className="w-auto" />
        </div>
        <div className="flex items-center gap-2 pb-0.5">
          <input
            id="compare"
            type="checkbox"
            checked={compare}
            onChange={e => setCompare(e.target.checked)}
            className="rounded border-border"
          />
          <label htmlFor="compare" className="text-sm text-muted-foreground cursor-pointer">
            Compare to previous month ({prev})
          </label>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 p-4">
          <p className="text-[10px] font-semibold text-emerald-600 uppercase tracking-widest mb-1">Total Revenue</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-300">{fmtN(totalRev)}</p>
          {compare && !lprev && <p className="text-xs text-emerald-600 mt-1">Prev: {fmtN(prevRev)}</p>}
        </div>
        <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4">
          <p className="text-[10px] font-semibold text-destructive uppercase tracking-widest mb-1">Total Expenses</p>
          <p className="text-xl font-bold text-destructive">{fmtN(totalExp)}</p>
          {compare && !lprev && <p className="text-xs text-destructive mt-1">Prev: {fmtN(prevExp)}</p>}
        </div>
        <div className={cn('rounded-xl border p-4', netProfit >= 0
          ? 'border-primary/20 bg-primary/5'
          : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20'
        )}>
          <p className={cn('text-[10px] font-semibold uppercase tracking-widest mb-1', netProfit >= 0 ? 'text-primary' : 'text-amber-600')}>
            Net Profit
          </p>
          <p className={cn('text-xl font-bold', netProfit >= 0 ? 'text-primary' : 'text-amber-700 dark:text-amber-300')}>
            {fmtN(netProfit)}
          </p>
          {compare && !lprev && <p className={cn('text-xs mt-1', netProfit >= 0 ? 'text-primary' : 'text-amber-600')}>Prev: {fmtN(prevNet)}</p>}
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : (
        <>
          <Section title="Revenue"  rows={revenue}  accentCls="text-emerald-600" valueKey="total_credits" />
          <Section title="Expenses" rows={expenses} accentCls="text-destructive" valueKey="total_debits" />

          <div className={cn('rounded-xl border-2 p-4 flex items-center justify-between', netProfit >= 0
            ? 'border-primary/30 bg-primary/5'
            : 'border-destructive/30 bg-destructive/5'
          )}>
            <span className={cn('text-base font-semibold', netProfit >= 0 ? 'text-primary' : 'text-destructive')}>
              Net Profit / (Loss)
            </span>
            <span className={cn('font-mono tabular-nums text-lg font-bold', netProfit >= 0 ? 'text-primary' : 'text-destructive')}>
              {fmtN(netProfit)}
            </span>
          </div>

          {compare && !lprev && prevRows.length > 0 && (
            <div className="mt-8">
              <h2 className="mb-3 text-sm font-semibold">Month-over-Month Comparison</h2>
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Account</TableHead>
                      <TableHead className="text-right">{month}</TableHead>
                      <TableHead className="text-right">{prev}</TableHead>
                      <TableHead className="text-right">Change</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {[...revenue, ...expenses].map((r, i) => {
                      const pv   = prevRows.find(p => p.account_id === r.account_id)
                      const key  = r.account_type === 'revenue' ? 'total_credits' : 'total_debits'
                      const curr = r[key] ?? 0
                      const pv_  = pv?.[key] ?? 0
                      const diff = curr - pv_
                      return (
                        <TableRow key={i}>
                          <TableCell>{r.account_name}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{fmtN(curr, r.currency)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{fmtN(pv_, r.currency)}</TableCell>
                          <TableCell className={cn('text-right font-mono tabular-nums font-medium', diff >= 0 ? 'text-emerald-600' : 'text-destructive')}>
                            {diff >= 0 ? '+' : ''}{fmtN(diff, r.currency)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
