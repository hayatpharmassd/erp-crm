import { useState } from 'react'
import { ChevronRight, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge, { type BadgeVariant } from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatUSD, formatSSP, formatDateTime, formatCurrency, cn } from '@/lib/utils'
import type { PayrollRun } from './usePayrollRuns'
import { usePayrollRunItems } from './usePayrollRunItems'
import PayslipModal from './PayslipModal'
import type { PayrollRunItemWithEmployee } from './usePayrollRunItems'

function statusVariant(s: PayrollRun['status']): BadgeVariant {
  return s === 'finalized' ? 'green' : 'amber'
}

interface RunRowProps {
  run: PayrollRun
  onViewPayslip: (item: PayrollRunItemWithEmployee, run: PayrollRun) => void
}

function RunRow({ run, onViewPayslip }: RunRowProps) {
  const [expanded, setExpanded] = useState(false)
  const { data: items = [], isLoading } = usePayrollRunItems(expanded ? run.id : null)

  return (
    <>
      <TableRow className="cursor-pointer" onClick={() => setExpanded((e) => !e)}>
        <TableCell className="font-medium">
          <ChevronRight className={cn('inline w-3.5 h-3.5 text-muted-foreground mr-1.5 transition-transform', expanded && 'rotate-90')} />
          {run.month_label}
        </TableCell>
        <TableCell className="text-right font-mono tabular-nums">{formatUSD(run.total_amount_usd)}</TableCell>
        <TableCell className="text-right font-mono tabular-nums">{formatSSP(run.total_amount_ssp)}</TableCell>
        <TableCell><Badge label={run.status} variant={statusVariant(run.status)} /></TableCell>
        <TableCell className="text-muted-foreground text-xs">{formatDateTime(run.created_at)}</TableCell>
      </TableRow>
      {expanded && (
        <TableRow>
          <TableCell colSpan={5} className="p-0">
            <div className="bg-muted/40 border-t border-border px-4 py-3">
              {isLoading ? (
                <div className="flex justify-center py-4"><Spinner size="sm" /></div>
              ) : items.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">No items in this run.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="text-xs">Employee</TableHead>
                      <TableHead className="text-xs text-right">Gross</TableHead>
                      <TableHead className="text-xs text-right">Tax</TableHead>
                      <TableHead className="text-xs text-right">Other</TableHead>
                      <TableHead className="text-xs text-right">Net Pay</TableHead>
                      <TableHead className="text-xs">Currency</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => {
                      const gross = item.currency === 'USD' ? item.gross_pay_usd : item.gross_pay_ssp
                      const net   = item.currency === 'USD' ? item.net_pay_usd   : item.net_pay_ssp
                      return (
                        <TableRow key={item.id} onClick={(e) => e.stopPropagation()}>
                          <TableCell className="text-xs font-medium">{item.employee?.full_name ?? '—'}</TableCell>
                          <TableCell className="text-xs text-right font-mono tabular-nums">{formatCurrency(gross, item.currency as 'USD' | 'SSP')}</TableCell>
                          <TableCell className="text-xs text-right font-mono tabular-nums text-destructive">{item.tax_deduction > 0 ? `−${item.tax_deduction.toFixed(2)}` : '—'}</TableCell>
                          <TableCell className="text-xs text-right font-mono tabular-nums text-destructive">{item.other_deduction > 0 ? `−${item.other_deduction.toFixed(2)}` : '—'}</TableCell>
                          <TableCell className="text-xs text-right font-mono tabular-nums font-semibold text-primary">{formatCurrency(net, item.currency as 'USD' | 'SSP')}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{item.currency}</TableCell>
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-muted-foreground hover:text-foreground"
                              onClick={(e) => { e.stopPropagation(); onViewPayslip(item, run) }}
                              title="View Payslip"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

function MobileRunCard({ run, onViewPayslip }: RunRowProps) {
  const [expanded, setExpanded] = useState(false)
  const { data: items = [], isLoading } = usePayrollRunItems(expanded ? run.id : null)

  return (
    <div className="rounded-lg border border-border bg-card text-sm">
      <button className="w-full p-3 text-left" onClick={() => setExpanded((e) => !e)}>
        <div className="flex items-center justify-between mb-1">
          <span className="font-semibold">{run.month_label}</span>
          <div className="flex items-center gap-2">
            <Badge label={run.status} variant={statusVariant(run.status)} />
            <ChevronRight className={cn('w-3.5 h-3.5 text-muted-foreground transition-transform', expanded && 'rotate-90')} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground">
          <span>USD: <strong className="text-foreground">{formatUSD(run.total_amount_usd)}</strong></span>
          <span>SSP: <strong className="text-foreground">{formatSSP(run.total_amount_ssp)}</strong></span>
        </div>
        <p className="text-xs text-muted-foreground mt-1">{formatDateTime(run.created_at)}</p>
      </button>

      {expanded && (
        <div className="border-t border-border px-3 py-2">
          {isLoading ? (
            <div className="flex justify-center py-3"><Spinner size="sm" /></div>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">No items.</p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => {
                const net = item.currency === 'USD' ? item.net_pay_usd : item.net_pay_ssp
                return (
                  <li key={item.id} className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium">{item.employee?.full_name ?? '—'}</p>
                      <p className="text-xs text-muted-foreground">Net: {formatCurrency(net, item.currency as 'USD' | 'SSP')}</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-foreground"
                      onClick={() => onViewPayslip(item, run)}
                      title="Payslip"
                    >
                      <FileText className="w-3.5 h-3.5" />
                    </Button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

interface Props { rows: PayrollRun[]; isLoading: boolean }

export default function PayrollRunsTable({ rows, isLoading }: Props) {
  const [payslip, setPayslip] = useState<{ item: PayrollRunItemWithEmployee; run: PayrollRun } | null>(null)

  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No payroll runs yet." />

  const handleViewPayslip = (item: PayrollRunItemWithEmployee, run: PayrollRun) => setPayslip({ item, run })

  return (
    <>
      {/* Mobile */}
      <div className="sm:hidden space-y-2 p-3">
        {rows.map((r) => <MobileRunCard key={r.id} run={r} onViewPayslip={handleViewPayslip} />)}
      </div>

      {/* Desktop */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Total USD</TableHead>
              <TableHead className="text-right">Total SSP</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => <RunRow key={r.id} run={r} onViewPayslip={handleViewPayslip} />)}
          </TableBody>
        </Table>
      </div>

      {payslip && (
        <PayslipModal item={payslip.item} run={payslip.run} onClose={() => setPayslip(null)} />
      )}
    </>
  )
}
