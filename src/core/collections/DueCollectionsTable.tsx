import { Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge, { type BadgeVariant } from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatDate, formatUSD, formatSSP } from '@/lib/utils'
import type { DueCollection } from '../../types'

function statusVariant(s: DueCollection['status']): BadgeVariant {
  return s === 'received' ? 'green' : s === 'partial' ? 'blue' : 'amber'
}

interface Props {
  rows: DueCollection[]
  isLoading: boolean
  onEdit?: (row: DueCollection) => void
  onDelete?: (row: DueCollection) => void
}

function RowActions({ row, onEdit, onDelete, locked }: { row: DueCollection; onEdit?: (r: DueCollection) => void; onDelete?: (r: DueCollection) => void; locked?: boolean }) {
  if (locked) {
    return <span className="text-[10px] uppercase tracking-wide text-muted-foreground">System</span>
  }
  if (!onEdit && !onDelete) return null
  return (
    <div className="flex items-center gap-1">
      {onEdit && (
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onEdit(row)} title="Edit">
          <Pencil className="w-3.5 h-3.5" />
        </Button>
      )}
      {onDelete && (
        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(row)} title="Delete">
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  )
}

export default function DueCollectionsTable({ rows, isLoading, onEdit, onDelete }: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No due collections yet." />

  const hasActions = !!(onEdit || onDelete)

  return (
    <>
      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium">{r.customer_name}</span>
              <div className="flex items-center gap-2">
                {r.invoice_payment_id ? <span className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 font-medium">Inv. pay</span> : r.customer_id ? <span className="text-[10px] uppercase text-primary font-medium">Inv.</span> : null}
                <Badge label={r.status} variant={statusVariant(r.status)} />
                <RowActions row={r} onEdit={onEdit} onDelete={onDelete} locked={!!r.invoice_payment_id} />
              </div>
            </div>
            <p className="text-xs text-muted-foreground mb-1">{formatDate(r.date)} · {r.collection_type ?? '—'}</p>
            <div className="grid grid-cols-3 gap-1 text-xs text-muted-foreground">
              <span>USD: <strong className="text-foreground">{formatUSD(r.amount_usd)}</strong></span>
              <span>SSP: <strong className="text-foreground">{formatSSP(r.amount_ssp)}</strong></span>
              <span>Due: <strong className="text-destructive">{formatUSD(r.outstanding_usd)}</strong></span>
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Amount USD</TableHead>
              <TableHead className="text-right">Amount SSP</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead>Source</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Notes</TableHead>
              {hasActions && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{formatDate(r.date)}</TableCell>
                <TableCell>{r.customer_name}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{formatUSD(r.amount_usd)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{formatSSP(r.amount_ssp)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums font-medium text-destructive">{formatUSD(r.outstanding_usd)}</TableCell>
                <TableCell className="text-muted-foreground text-xs">{r.invoice_payment_id ? 'Invoice pay' : 'Field'}</TableCell>
                <TableCell className="text-muted-foreground">{r.collection_type ?? '—'}</TableCell>
                <TableCell><Badge label={r.status} variant={statusVariant(r.status)} /></TableCell>
                <TableCell className="text-muted-foreground max-w-xs truncate">{r.notes ?? '—'}</TableCell>
                {hasActions && <TableCell><RowActions row={r} onEdit={onEdit} onDelete={onDelete} locked={!!r.invoice_payment_id} /></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
