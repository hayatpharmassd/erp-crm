import { useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useCashFlow } from '../../core/reports/useCashFlow'
import { currentMonthLabel } from '../../lib/utils'
import { auditExportCsv } from '../../lib/audit'
import Spinner from '../../components/ui/Spinner'
import type { CashFlowRow } from '../../types'

const SOURCE_LABEL: Record<string, string> = {
  collection:   'Sales Collections',
  expense:      'Expense Payments',
  payroll:      'Payroll',
  transfer:     'Internal Transfers',
  custody:      'Custody Movements',
  ssp_exchange: 'SSP / USD Exchange',
  correction:   'Corrections',
}

const SOURCE_SECTION: Record<string, 'operating' | 'financing' | 'internal'> = {
  collection:   'operating',
  expense:      'operating',
  payroll:      'financing',
  ssp_exchange: 'financing',
  transfer:     'internal',
  custody:      'internal',
  correction:   'operating',
}

function SectionBlock({ title, rows, accentCls }: { title: string; rows: CashFlowRow[]; accentCls: string }) {
  const net = rows.reduce((s, r) => s + (r.net ?? 0), 0)
  return (
    <div className="mb-6">
      <h2 className={cn('mb-2 text-[10px] font-semibold uppercase tracking-widest', accentCls)}>{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground px-1">No activity this period.</p>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Activity</TableHead>
                <TableHead>Account</TableHead>
                <TableHead className="text-right">In</TableHead>
                <TableHead className="text-right">Out</TableHead>
                <TableHead className="text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>{SOURCE_LABEL[r.source_type ?? ''] ?? r.source_type}</TableCell>
                  <TableCell className="text-muted-foreground text-xs">{r.account_name} ({r.currency})</TableCell>
                  <TableCell className="text-right font-mono tabular-nums text-emerald-600">
                    {r.total_in ? `+${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(r.total_in)}` : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums text-destructive">
                    {r.total_out ? `−${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(r.total_out)}` : '—'}
                  </TableCell>
                  <TableCell className={cn('text-right font-mono tabular-nums font-medium', (r.net ?? 0) >= 0 ? 'text-emerald-600' : 'text-destructive')}>
                    {(r.net ?? 0) >= 0 ? '+' : ''}{new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(r.net ?? 0)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="border-t border-border bg-muted/30 px-4 py-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-muted-foreground">Net {title}</span>
            <span className={cn('font-mono tabular-nums text-sm font-semibold', net >= 0 ? 'text-emerald-600' : 'text-destructive')}>
              {net >= 0 ? '+' : ''}{new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(net)}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default function CashFlowPage() {
  const [month, setMonth] = useState(currentMonthLabel())
  const { data: rows = [], isLoading } = useCashFlow(month)

  const operating = rows.filter(r => SOURCE_SECTION[r.source_type ?? ''] === 'operating')
  const financing = rows.filter(r => SOURCE_SECTION[r.source_type ?? ''] === 'financing')
  const internal  = rows.filter(r => SOURCE_SECTION[r.source_type ?? ''] === 'internal')

  const netOp  = operating.reduce((s, r) => s + (r.net ?? 0), 0)
  const netFin = financing.reduce((s, r) => s + (r.net ?? 0), 0)
  const netAll = netOp + netFin

  function handleExport() {
    auditExportCsv({
      filename: `cash-flow-${month}.csv`,
      tableName: 'v_cash_flow',
      module: 'FIN',
      resourceLabel: `Cash flow ${month}`,
      recordIds: rows.map((r, i) => `${r.source_type ?? 'row'}-${r.account_name ?? i}`),
      headers: ['Section', 'Activity', 'Account', 'Currency', 'Cash In', 'Cash Out', 'Net'],
      rows: rows.map(r => [
        SOURCE_SECTION[r.source_type ?? ''] ?? 'other',
        SOURCE_LABEL[r.source_type ?? ''] ?? r.source_type ?? '',
        r.account_name ?? '', r.currency ?? '',
        r.total_in ?? 0, r.total_out ?? 0, r.net ?? 0,
      ]),
    })
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:mb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cash Flow Statement</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Cash movements by activity type for the selected period</p>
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

      <div className="mb-6 flex items-center gap-3 print:hidden">
        <Label>Period:</Label>
        <Input
          type="month"
          value={month}
          onChange={e => setMonth(e.target.value)}
          className="w-auto"
        />
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div className={cn('rounded-xl border p-4', netOp >= 0
          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20'
          : 'border-destructive/20 bg-destructive/5'
        )}>
          <p className={cn('text-[10px] font-semibold uppercase tracking-widest mb-1', netOp >= 0 ? 'text-emerald-600' : 'text-destructive')}>
            Operating Activities
          </p>
          <p className={cn('text-xl font-bold', netOp >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-destructive')}>
            {netOp >= 0 ? '+' : ''}{new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(netOp)}
          </p>
        </div>
        <div className={cn('rounded-xl border p-4', netFin >= 0
          ? 'border-primary/20 bg-primary/5'
          : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20'
        )}>
          <p className={cn('text-[10px] font-semibold uppercase tracking-widest mb-1', netFin >= 0 ? 'text-primary' : 'text-amber-600')}>
            Financing Activities
          </p>
          <p className={cn('text-xl font-bold', netFin >= 0 ? 'text-primary' : 'text-amber-700 dark:text-amber-300')}>
            {netFin >= 0 ? '+' : ''}{new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(netFin)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Net Cash Change</p>
          <p className={cn('text-xl font-bold', netAll >= 0 ? '' : 'text-destructive')}>
            {netAll >= 0 ? '+' : ''}{new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(netAll)}
          </p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : (
        <>
          <SectionBlock title="Operating Activities"      rows={operating} accentCls="text-emerald-600" />
          <SectionBlock title="Financing Activities"      rows={financing} accentCls="text-primary" />
          {internal.length > 0 && (
            <SectionBlock title="Internal Movements (memo)" rows={internal} accentCls="text-muted-foreground" />
          )}
        </>
      )}
    </div>
  )
}
