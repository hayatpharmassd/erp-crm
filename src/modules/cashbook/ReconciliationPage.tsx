import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useMonthlyReconciliation } from './useMonthlyReconciliation'
import Spinner from '../../components/ui/Spinner'

function fmt(n: number | null) {
  if (n == null) return '—'
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function exportCSV(rows: ReturnType<typeof useMonthlyReconciliation>['data']) {
  if (!rows?.length) return
  const headers = ['Month', 'USD Received', 'USD Paid Out', 'SSP Received', 'SSP Paid Out', 'SSP→USD Equiv.', 'Variance']
  const lines = [
    headers.join(','),
    ...rows.map((r) => [
      r.month ?? '',
      r.total_usd_received ?? 0,
      r.total_usd_paid_out ?? 0,
      r.total_ssp_received ?? 0,
      r.total_ssp_paid_out ?? 0,
      r.ssp_converted_to_usd ?? 0,
      r.variance ?? 0,
    ].join(',')),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'cashbook-reconciliation.csv'; a.click()
  URL.revokeObjectURL(url)
}

export default function ReconciliationPage() {
  const { data = [], isLoading } = useMonthlyReconciliation()

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Monthly Reconciliation</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Cashbook summary for month-end review</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => exportCSV(data)} disabled={!data.length}>
          <Download className="w-4 h-4 mr-1.5" />Export CSV
        </Button>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data yet.</p>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">USD Received</TableHead>
                <TableHead className="text-right">USD Paid Out</TableHead>
                <TableHead className="text-right">SSP Received</TableHead>
                <TableHead className="text-right">SSP Paid Out</TableHead>
                <TableHead className="text-right">SSP→USD Equiv.</TableHead>
                <TableHead className="text-right">Variance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((r) => {
                const variance = r.variance ?? 0
                const ok = Math.abs(variance) <= 1
                return (
                  <TableRow key={r.month}>
                    <TableCell className="font-medium">{r.month}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-emerald-600">{fmt(r.total_usd_received)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-destructive">{fmt(r.total_usd_paid_out)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{fmt(r.total_ssp_received)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{fmt(r.total_ssp_paid_out)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">{fmt(r.ssp_converted_to_usd)}</TableCell>
                    <TableCell className="text-right">
                      <span className={cn('inline-flex items-center justify-end gap-1 px-2 py-0.5 rounded text-xs font-mono tabular-nums font-semibold',
                        ok
                          ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400'
                          : 'bg-destructive/10 text-destructive'
                      )}>
                        {fmt(r.variance)}
                      </span>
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
