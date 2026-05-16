import { Pencil, Trash2, CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge, { type BadgeVariant } from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatDate, formatUSD, formatSSP, daysOverdue } from '@/lib/utils'
import type { Payable } from './usePayables'

function statusVariant(s: Payable['status']): BadgeVariant {
  return s === 'paid' ? 'green' : s === 'partial' ? 'blue' : s === 'overdue' ? 'red' : 'amber'
}

function kindLabel(kind: string | undefined): string {
  if (kind === 'trust_depositor') return 'Trust'
  if (kind === 'employee_savings') return 'Savings'
  return 'Supplier'
}

function agingVariant(days: number): BadgeVariant {
  if (days <= 7) return 'green'
  if (days <= 14) return 'amber'
  return 'red'
}

interface Props {
  rows: Payable[]
  isLoading: boolean
  onEdit?: (row: Payable) => void
  onPayment?: (row: Payable) => void
  onDelete?: (row: Payable) => void
}

export default function PayablesTable({ rows, isLoading, onEdit, onPayment, onDelete }: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No payables yet." />

  return (
    <>
      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {rows.map((r) => {
          const overdue = r.due_date ? daysOverdue(r.due_date) : null
          return (
            <div key={r.id} className="rounded-lg border border-border bg-card p-3 text-sm">
              <div className="flex items-center justify-between mb-1 gap-2">
                <span className="font-medium truncate">{r.vendor_name}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <Badge label={kindLabel(r.payable_kind)} variant="purple" />
                  <Badge label={r.status} variant={statusVariant(r.status)} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground mb-1">{formatDate(r.date)}{r.description ? ` · ${r.description}` : ''}</p>
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground mb-2">
                <span>USD: <strong className="text-foreground">{formatUSD(r.amount_usd)}</strong></span>
                <span>SSP: <strong className="text-foreground">{formatSSP(r.amount_ssp)}</strong></span>
                <span>Outstanding: <strong className="text-destructive">{formatUSD(r.outstanding_usd)}</strong></span>
              </div>
              {overdue !== null && (
                <div className="mb-2">
                  <Badge label={overdue <= 0 ? `Due in ${Math.abs(overdue)}d` : `${overdue}d overdue`} variant={agingVariant(overdue)} />
                </div>
              )}
              <div className="flex gap-1 mt-1">
                {onEdit && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onEdit(r)} title="Edit"><Pencil className="w-3.5 h-3.5" /></Button>}
                {onPayment && r.status !== 'paid' && <Button variant="ghost" size="sm" className="h-7 text-xs text-emerald-600 hover:text-emerald-700" onClick={() => onPayment(r)}><CreditCard className="w-3 h-3 mr-1" />Pay</Button>}
                {onDelete && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(r)} title="Delete"><Trash2 className="w-3.5 h-3.5" /></Button>}
              </div>
            </div>
          )
        })}
      </div>

      {/* Desktop table */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Amount USD</TableHead>
              <TableHead className="text-right">Amount SSP</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead>Due Date</TableHead>
              <TableHead>Aging</TableHead>
              <TableHead>Status</TableHead>
              {(onEdit || onPayment || onDelete) && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const overdue = r.due_date ? daysOverdue(r.due_date) : null
              return (
                <TableRow key={r.id}>
                  <TableCell>{formatDate(r.date)}</TableCell>
                  <TableCell><Badge label={kindLabel(r.payable_kind)} variant="purple" /></TableCell>
                  <TableCell className="font-medium">{r.vendor_name}</TableCell>
                  <TableCell className="text-muted-foreground max-w-xs truncate">{r.description ?? '—'}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatUSD(r.amount_usd)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{formatSSP(r.amount_ssp)}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums font-medium text-destructive">{formatUSD(r.outstanding_usd)}</TableCell>
                  <TableCell className="text-muted-foreground">{r.due_date ? formatDate(r.due_date) : '—'}</TableCell>
                  <TableCell>
                    {overdue !== null
                      ? <Badge label={overdue <= 0 ? `Due in ${Math.abs(overdue)}d` : `${overdue}d overdue`} variant={agingVariant(overdue)} />
                      : '—'}
                  </TableCell>
                  <TableCell><Badge label={r.status} variant={statusVariant(r.status)} /></TableCell>
                  {(onEdit || onPayment || onDelete) && (
                    <TableCell>
                      <div className="flex items-center gap-1">
                        {onEdit && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onEdit(r)} title="Edit"><Pencil className="w-3.5 h-3.5" /></Button>}
                        {onPayment && r.status !== 'paid' && <Button variant="ghost" size="icon" className="h-7 w-7 text-emerald-600 hover:text-emerald-700" onClick={() => onPayment(r)} title="Record Payment"><CreditCard className="w-3.5 h-3.5" /></Button>}
                        {onDelete && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(r)} title="Delete"><Trash2 className="w-3.5 h-3.5" /></Button>}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
