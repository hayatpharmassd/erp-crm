import { Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge, { type BadgeVariant } from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatDate, formatUSD, formatSSP } from '@/lib/utils'
import type { DailyCollection } from '../../types'

function statusVariant(s: DailyCollection['status']): BadgeVariant {
  return s === 'confirmed' ? 'green' : s === 'discrepancy' ? 'red' : 'amber'
}

interface Props {
  rows: DailyCollection[]
  isLoading: boolean
  onEdit?: (row: DailyCollection) => void
  onDelete?: (row: DailyCollection) => void
}

function RowActions({ row, onEdit, onDelete }: { row: DailyCollection; onEdit?: (r: DailyCollection) => void; onDelete?: (r: DailyCollection) => void }) {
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

export default function DailyCollectionsTable({ rows, isLoading, onEdit, onDelete }: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No daily collections yet." />

  const hasActions = !!(onEdit || onDelete)

  return (
    <>
      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {rows.map((r) => (
          <div key={r.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium">{formatDate(r.date)}</span>
              <div className="flex items-center gap-2">
                <Badge label={r.status} variant={statusVariant(r.status)} />
                <RowActions row={r} onEdit={onEdit} onDelete={onDelete} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              <span>Net Sales: <strong className="text-foreground">{formatUSD(r.net_sales_usd)}</strong></span>
              <span>Submitted USD: <strong className="text-foreground">{formatUSD(r.submitted_usd)}</strong></span>
              <span>Submitted SSP: <strong className="text-foreground">{formatSSP(r.submitted_ssp)}</strong></span>
              <span>Rate: <strong className="text-foreground">{Number(r.rate_used).toLocaleString()}</strong></span>
            </div>
            {r.notes && <p className="mt-1 text-xs text-muted-foreground truncate">{r.notes}</p>}
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Net Sales</TableHead>
              <TableHead>Submitted USD</TableHead>
              <TableHead>Submitted SSP</TableHead>
              <TableHead>SSP Equiv.</TableHead>
              <TableHead>Rate</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Notes</TableHead>
              {hasActions && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{formatDate(r.date)}</TableCell>
                <TableCell className="font-mono tabular-nums">{formatUSD(r.net_sales_usd)}</TableCell>
                <TableCell className="font-mono tabular-nums">{formatUSD(r.submitted_usd)}</TableCell>
                <TableCell className="font-mono tabular-nums">{formatSSP(r.submitted_ssp)}</TableCell>
                <TableCell className="font-mono tabular-nums">{formatSSP(r.ssp_equivalent)}</TableCell>
                <TableCell className="text-muted-foreground tabular-nums">{Number(r.rate_used).toLocaleString()}</TableCell>
                <TableCell><Badge label={r.status} variant={statusVariant(r.status)} /></TableCell>
                <TableCell className="text-muted-foreground max-w-xs truncate">{r.notes ?? '—'}</TableCell>
                {hasActions && <TableCell><RowActions row={r} onEdit={onEdit} onDelete={onDelete} /></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
