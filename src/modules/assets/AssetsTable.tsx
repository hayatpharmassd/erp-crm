import { Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatCurrency, formatDate } from '@/lib/utils'
import type { Asset } from './useAssets'

interface Props {
  rows: Asset[]
  isLoading: boolean
  onEdit?: (row: Asset) => void
  onDelete?: (row: Asset) => void
}

export default function AssetsTable({ rows, isLoading, onEdit, onDelete }: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No assets yet." />

  return (
    <>
      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {rows.map((a) => (
          <div key={a.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium">{a.name}</span>
              <Badge label={a.is_active ? 'Active' : 'Disposed'} variant={a.is_active ? 'green' : 'gray'} />
            </div>
            <p className="text-xs text-muted-foreground mb-1">
              {a.category ?? '—'}{a.purchase_date ? ` · ${formatDate(a.purchase_date)}` : ''}
            </p>
            <div className="grid grid-cols-2 gap-1 text-xs text-muted-foreground mb-2">
              <span>Purchase: <strong className="text-foreground">{formatCurrency(a.purchase_value, a.currency)}</strong></span>
              <span>Book Value: <strong className="text-foreground">{formatCurrency(a.current_value, a.currency)}</strong></span>
              <span>Depreciation: <strong className="text-foreground">{(Number(a.depreciation_rate) * 100).toFixed(1)}%</strong></span>
            </div>
            <div className="flex gap-1 mt-1">
              {onEdit && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onEdit(a)} title="Edit"><Pencil className="w-3.5 h-3.5" /></Button>}
              {onDelete && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(a)} title="Delete"><Trash2 className="w-3.5 h-3.5" /></Button>}
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Purchase Date</TableHead>
              <TableHead className="text-right">Purchase Value</TableHead>
              <TableHead className="text-right">Book Value</TableHead>
              <TableHead>Depreciation</TableHead>
              <TableHead>Status</TableHead>
              {(onEdit || onDelete) && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.name}</TableCell>
                <TableCell className="text-muted-foreground">{a.category ?? '—'}</TableCell>
                <TableCell className="text-muted-foreground">{a.purchase_date ? formatDate(a.purchase_date) : '—'}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{formatCurrency(a.purchase_value, a.currency)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums font-medium">{formatCurrency(a.current_value, a.currency)}</TableCell>
                <TableCell className="text-muted-foreground">{(Number(a.depreciation_rate) * 100).toFixed(1)}%</TableCell>
                <TableCell><Badge label={a.is_active ? 'Active' : 'Disposed'} variant={a.is_active ? 'green' : 'gray'} /></TableCell>
                {(onEdit || onDelete) && (
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {onEdit && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onEdit(a)} title="Edit"><Pencil className="w-3.5 h-3.5" /></Button>}
                      {onDelete && <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(a)} title="Delete"><Trash2 className="w-3.5 h-3.5" /></Button>}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
