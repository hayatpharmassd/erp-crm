import { Pencil, Trash2, Paperclip, CheckCircle, XCircle, Banknote } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge, { type BadgeVariant } from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatDate, formatCurrency } from '@/lib/utils'
import { supabase } from '../../lib/supabase'
import type { Expense } from './useExpenses'

function statusVariant(s: Expense['status']): BadgeVariant {
  if (s === 'paid') return 'blue'
  if (s === 'approved') return 'green'
  if (s === 'rejected') return 'red'
  if (s === 'pending_approval') return 'amber'
  return 'gray'
}

async function openReceipt(path: string) {
  const { data } = await supabase.storage.from('expense-receipts').createSignedUrl(path, 3600)
  if (data?.signedUrl) window.open(data.signedUrl, '_blank')
}

interface Props {
  rows: Expense[]
  isLoading: boolean
  onEdit?: (row: Expense) => void
  onDelete?: (row: Expense) => void
  onApprove?: (row: Expense) => void
  onReject?: (row: Expense) => void
  onPayClaim?: (row: Expense) => void
}

export default function ExpensesTable({ rows, isLoading, onEdit, onDelete, onApprove, onReject, onPayClaim }: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No expenses yet." />

  const byCategory: Record<string, Expense[]> = {}
  rows.forEach((r) => {
    const cat = r.category ?? 'Uncategorised'
    if (!byCategory[cat]) byCategory[cat] = []
    byCategory[cat].push(r)
  })

  return (
    <div className="space-y-6">
      {Object.entries(byCategory).map(([cat, items]) => (
        <div key={cat}>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2 px-1">{cat}</p>

          <div className="sm:hidden space-y-2">
            {items.map((e) => (
              <div key={e.id} className="rounded-lg border border-border bg-card p-3 text-sm">
                <div className="flex items-center justify-between mb-0.5 gap-2">
                  <span className="font-medium truncate mr-2">{e.description}</span>
                  <span className="font-mono font-semibold shrink-0">{formatCurrency(e.amount, e.currency)}</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap mt-1">
                  <span className="text-xs text-muted-foreground">{formatDate(e.date)}</span>
                  {e.entry_kind === 'claim' && <Badge label="Claim" variant="purple" />}
                  <Badge label={e.status.replace(/_/g, ' ')} variant={statusVariant(e.status)} />
                  {e.receipt_url && (
                    <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => openReceipt(e.receipt_url!)} title="View receipt">
                      <Paperclip className="w-3 h-3" />
                    </Button>
                  )}
                  <div className="flex gap-1 ml-auto">
                    {onPayClaim && e.entry_kind === 'claim' && e.status === 'approved' && (
                      <Button variant="ghost" size="sm" className="h-6 text-xs text-primary" onClick={() => onPayClaim(e)} title="Pay claim">
                        <Banknote className="w-3 h-3 mr-0.5" />Pay
                      </Button>
                    )}
                    {onApprove && e.status === 'pending_approval' && (
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-emerald-600" onClick={() => onApprove(e)} title="Approve">
                        <CheckCircle className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {onReject && e.status === 'pending_approval' && (
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => onReject(e)} title="Reject">
                        <XCircle className="w-3.5 h-3.5" />
                      </Button>
                    )}
                    {onEdit && (
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground" onClick={() => onEdit(e)} title="Edit">
                        <Pencil className="w-3 h-3" />
                      </Button>
                    )}
                    {onDelete && (
                      <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-destructive" onClick={() => onDelete(e)} title="Delete">
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Currency</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead />
                  {(onEdit || onApprove || onDelete || onPayClaim) && <TableHead />}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="text-muted-foreground">{formatDate(e.date)}</TableCell>
                    <TableCell className="font-medium">{e.description}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatCurrency(e.amount, e.currency)}</TableCell>
                    <TableCell className="text-muted-foreground">{e.currency}</TableCell>
                    <TableCell>
                      {e.entry_kind === 'claim' ? <Badge label="Claim" variant="purple" /> : <span className="text-muted-foreground text-xs">Direct</span>}
                    </TableCell>
                    <TableCell><Badge label={e.status.replace(/_/g, ' ')} variant={statusVariant(e.status)} /></TableCell>
                    <TableCell>
                      {e.receipt_url && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => openReceipt(e.receipt_url!)} title="View receipt">
                          <Paperclip className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </TableCell>
                    {(onEdit || onApprove || onReject || onDelete || onPayClaim) && (
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {onPayClaim && e.entry_kind === 'claim' && e.status === 'approved' && (
                            <Button variant="ghost" size="sm" className="h-7 text-xs text-primary" onClick={() => onPayClaim(e)} title="Pay claim">
                              <Banknote className="w-3.5 h-3.5 mr-0.5" />Pay
                            </Button>
                          )}
                          {onApprove && e.status === 'pending_approval' && (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-emerald-600 hover:text-emerald-700" onClick={() => onApprove(e)} title="Approve">
                              <CheckCircle className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {onReject && e.status === 'pending_approval' && (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onReject(e)} title="Reject">
                              <XCircle className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {onEdit && (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" onClick={() => onEdit(e)} title="Edit">
                              <Pencil className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {onDelete && (
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => onDelete(e)} title="Delete">
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ))}
    </div>
  )
}
