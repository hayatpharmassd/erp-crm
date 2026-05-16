import { useState } from 'react'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useInvoices } from '../../modules/invoices/useInvoices'
import { formatUSD, formatDate, formatCurrency } from '../../lib/utils'
import Spinner from '../../components/ui/Spinner'

const BUCKETS = ['0-30 days', '31-60 days', '61-90 days', '90+ days'] as const

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function agingBadgeCls(bucket: string) {
  if (bucket === '0-30 days')  return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
  if (bucket === '31-60 days') return 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400 border-amber-200 dark:border-amber-800'
  if (bucket === '61-90 days') return 'bg-orange-50 text-orange-700 dark:bg-orange-950 dark:text-orange-400 border-orange-200 dark:border-orange-800'
  return 'bg-red-50 text-destructive dark:bg-red-950 border-red-200 dark:border-red-800'
}

function agingValueCls(bucket: string) {
  if (bucket === '0-30 days')  return 'text-emerald-700 dark:text-emerald-300'
  if (bucket === '31-60 days') return 'text-amber-700 dark:text-amber-300'
  if (bucket === '61-90 days') return 'text-orange-700 dark:text-orange-300'
  return 'text-destructive'
}

export default function InvoiceAgingPage() {
  const [typeFilter, setTypeFilter] = useState('')
  const { data: invoices = [], isLoading } = useInvoices({ customerTypeFilter: typeFilter })

  const summary = BUCKETS.map((bucket) => {
    const rows = invoices.filter((i) => i.aging_bucket === bucket)
    return { bucket, count: rows.length, total: rows.reduce((s, i) => s + (i.currency === 'USD' ? i.balance_due : 0), 0) }
  })

  const grandTotal = invoices.reduce((s, i) => s + (i.currency === 'USD' ? i.balance_due : 0), 0)
  const grandCount = invoices.length

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Invoice Aging Report</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          {grandCount} open invoice{grandCount !== 1 ? 's' : ''} · {formatUSD(grandTotal)} total balance (USD)
        </p>
      </div>

      <div className="flex items-center gap-3 mb-6">
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectCls}>
          <option value="">All customer types</option>
          <option value="retail">Retail</option>
          <option value="wholesale">Wholesale</option>
          <option value="employee">Employee</option>
          <option value="clinic">Clinic</option>
          <option value="other">Other</option>
        </select>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {summary.map(({ bucket, count, total }) => (
          <div key={bucket} className={cn('rounded-xl border p-4', agingBadgeCls(bucket))}>
            <p className="text-[10px] font-semibold uppercase tracking-widest">{bucket}</p>
            <p className={cn('mt-1 text-xl font-semibold', agingValueCls(bucket))}>{formatUSD(total)}</p>
            <p className="text-xs mt-0.5 opacity-70">{count} invoice{count !== 1 ? 's' : ''}</p>
          </div>
        ))}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12"><Spinner size="md" /></div>
      ) : invoices.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">No open invoices.</div>
      ) : (
        <div className="space-y-6">
          {BUCKETS.map((bucket) => {
            const rows = invoices.filter((i) => i.aging_bucket === bucket)
            if (rows.length === 0) return null
            const bucketTotal = rows.reduce((s, i) => s + (i.currency === 'USD' ? i.balance_due : 0), 0)
            return (
              <div key={bucket}>
                <div className="flex items-center justify-between mb-2">
                  <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium border', agingBadgeCls(bucket))}>
                    {bucket}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {rows.length} invoice{rows.length !== 1 ? 's' : ''} · {formatUSD(bucketTotal)} USD balance
                  </span>
                </div>
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Invoice #</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Days Out</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Paid</TableHead>
                        <TableHead className="text-right">Balance</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((inv) => (
                        <TableRow key={inv.id}>
                          <TableCell className="font-mono font-medium">{inv.invoice_number}</TableCell>
                          <TableCell>{inv.customer_name}</TableCell>
                          <TableCell className="text-muted-foreground capitalize">{inv.customer_type}</TableCell>
                          <TableCell className="text-muted-foreground text-xs">{formatDate(inv.invoice_date)}</TableCell>
                          <TableCell className="text-right font-semibold">{inv.days_outstanding}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">{formatCurrency(inv.total_amount, inv.currency)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-emerald-600">{formatCurrency(inv.total_paid, inv.currency)}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums font-semibold text-destructive">{formatCurrency(inv.balance_due, inv.currency)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="border-t border-border bg-muted/30 px-4 py-2 flex items-center justify-end gap-4">
                    <span className="text-sm font-semibold text-muted-foreground">Subtotal</span>
                    <span className="font-mono tabular-nums text-sm font-semibold text-destructive">{formatUSD(bucketTotal)}</span>
                  </div>
                </div>
              </div>
            )
          })}

          <div className="rounded-xl border border-border bg-muted/50 px-5 py-3 flex justify-between items-center">
            <span className="text-sm font-semibold">Grand Total (USD balances)</span>
            <span className="font-mono tabular-nums text-lg font-bold text-destructive">{formatUSD(grandTotal)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
