import { Fragment, useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, ChevronRight, X, ArrowRightLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useCustomers } from './useCustomers'
import { useInvoices, type InvoicePaymentBucket } from './useInvoices'
import { useInvoicePayments } from './useInvoicePayments'
import AddCustomerModal from './AddCustomerModal'
import AddInvoiceModal from './AddInvoiceModal'
import EditInvoiceModal from './EditInvoiceModal'
import RecordPaymentModal from './RecordPaymentModal'
import { Link } from 'react-router-dom'
import CustomerStatementModal from './CustomerStatementModal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import Spinner from '../../components/ui/Spinner'
import { useAuth } from '../../hooks/useAuth'
import InvoiceLinesPanel from '@/modules/invoices/InvoiceLinesPanel'
import { usePharmaErpActive, useInvoiceGridColumns } from '@/modules/industry'
import { supabase } from '../../lib/supabase'
import { wholesaleDb } from '@/lib/wholesaleDb'
import AdminOverrideModal from '@/components/commercial/AdminOverrideModal'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { formatUSD, formatSSP, formatDate, formatCurrency } from '../../lib/utils'
import ExportMenu from '@/components/export/ExportMenu'
import InvoicePaymentProgress from '@/components/invoices/InvoicePaymentProgress'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import type { CustomerOutstanding, InvoiceAging } from '../../types'

type Tab = 'customers' | 'invoices' | 'payments'

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function agingBadgeCls(bucket: string) {
  if (bucket === '0-30 days') return 'bg-emerald-50 text-emerald-700'
  if (bucket === '31-60 days') return 'bg-amber-50 text-amber-700'
  if (bucket === '61-90 days') return 'bg-orange-50 text-orange-700'
  return 'bg-red-50 text-[#F06292]'
}

function statusBadgeCls(status: string) {
  if (status === 'paid') return 'bg-emerald-50 text-[#31C48D]'
  if (status === 'partial') return 'bg-amber-50 text-amber-700'
  if (status === 'written_off') return 'bg-[#F7F9FB] text-[#6B7280]'
  return 'bg-red-50 text-[#F06292]'
}

function paymentStatusBadgeCls(status: string) {
  if (status === 'confirmed') return 'bg-emerald-50 text-[#31C48D]'
  if (status === 'discrepancy') return 'bg-red-50 text-[#F06292]'
  return 'bg-amber-50 text-amber-700'
}

export default function InvoicesPage() {
  const { role, user } = useAuth()
  const [tab, setTab] = useState<Tab>('customers')

  const [showAddCustomer,   setShowAddCustomer]   = useState(false)
  const [showAddInvoice,    setShowAddInvoice]     = useState(false)
  const [showMigration,     setShowMigration]      = useState(false)
  const [showRecordPayment, setShowRecordPayment]  = useState(false)
  const [selectedCustomer,  setSelectedCustomer]   = useState<CustomerOutstanding | null>(null)
  const [selectedInvoice,   setSelectedInvoice]    = useState<InvoiceAging | null>(null)
  const [editingInvoice,    setEditingInvoice]     = useState<InvoiceAging | null>(null)
  const [voidConfirmId,     setVoidConfirmId]      = useState<string | null>(null)
  const [expandedPaymentId, setExpandedPaymentId]  = useState<string | null>(null)
  const [deletingInvoiceId, setDeletingInvoiceId]  = useState<string | null>(null)
  const [paidDeleteOverride, setPaidDeleteOverride] = useState<{ invoiceId: string } | null>(null)
  const [deletingPaymentId, setDeletingPaymentId]  = useState<string | null>(null)

  const [customerSearch, setCustomerSearch] = useState('')
  const [statusFilter,   setStatusFilter]   = useState('')
  const [agingFilter,    setAgingFilter]    = useState('')
  const [typeFilter,     setTypeFilter]     = useState('')
  const [paymentBucket, setPaymentBucket] = useState<InvoicePaymentBucket>('')

  const { data: customers = [], isLoading: custLoading } = useCustomers()
  const { data: invoices  = [], isLoading: invLoading  } = useInvoices({
    statusFilter,
    agingFilter,
    customerTypeFilter: typeFilter,
    paymentBucket,
  })
  const { data: payments  = [], isLoading: pmtLoading  } = useInvoicePayments()

  const pharmaErp = usePharmaErpActive()
  const invoiceColumns = useInvoiceGridColumns()
  const industryExtensionColumns = invoiceColumns.filter((c) => c.kind === 'industry')

  const canWrite    = role === 'accounting_assistant' || role === 'accountant' || role === 'admin'
  const canVoid     = role === 'accountant' || role === 'admin'
  const canWMRecord = role === 'wholesale_manager' || role === 'accounting_assistant' || role === 'accountant' || role === 'admin'
  const isAdmin     = role === 'admin'

  useEffect(() => {
    function handleNew() {
      if (tab === 'invoices'  && canWrite)    setShowAddInvoice(true)
      if (tab === 'payments'  && canWMRecord) setShowRecordPayment(true)
      if (tab === 'customers' && canWrite)    setShowAddCustomer(true)
    }
    document.addEventListener('app:shortcut:new', handleNew)
    return () => document.removeEventListener('app:shortcut:new', handleNew)
  }, [tab, canWrite, canWMRecord])

  const filteredCustomers = customers.filter((c) =>
    !customerSearch || c.name.toLowerCase().includes(customerSearch.toLowerCase())
  )

  const totalOutstanding  = customers.reduce((s, c) => s + c.total_outstanding, 0)
  const totalOpenInvoices = customers.reduce((s, c) => s + c.open_invoices, 0)

  const deleteInvoiceMutation = useMutation({
    mutationFn: async (invoiceId: string) => {
      const { data, error } = await supabase
        .from('invoices')
        .update({ deleted_at: new Date().toISOString(), deleted_by: user?.id })
        .eq('id', invoiceId)
        .select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      setDeletingInvoiceId(null)
      setSelectedInvoice(null)
      toast.success('Invoice removed.')
    },
  })

  const deletePaidInvoiceMutation = useMutation({
    mutationFn: async ({ invoiceId, overrideId }: { invoiceId: string; overrideId: string }) => {
      const { error } = await wholesaleDb.rpc('soft_delete_invoice_with_override', {
        p_invoice_id: invoiceId,
        p_override_id: overrideId,
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      setPaidDeleteOverride(null)
      setSelectedInvoice(null)
      toast.success('Paid invoice removed with security override logged.')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Delete blocked'),
  })

  const deletePaymentMutation = useMutation({
    mutationFn: async (paymentId: string) => {
      const { data, error } = await supabase
        .from('invoice_payments')
        .update({ deleted_at: new Date().toISOString(), deleted_by: user?.id })
        .eq('id', paymentId)
        .select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.all() })
      setDeletingPaymentId(null)
      toast.success('Payment removed.')
    },
  })

  const voidMutation = useMutation({
    mutationFn: async (invoiceId: string) => {
      const { error } = await supabase
        .from('invoices')
        .update({ payment_status: 'written_off', updated_at: new Date().toISOString() })
        .eq('id', invoiceId)
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      setVoidConfirmId(null)
      setSelectedInvoice(null)
      toast.success('Invoice marked as written off.')
    },
  })

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Invoices & Due Collections</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {totalOpenInvoices} open invoice{totalOpenInvoices !== 1 ? 's' : ''} · {formatUSD(totalOutstanding)} outstanding
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canWMRecord && (
            <Button onClick={() => setShowRecordPayment(true)}>
              <Plus className="w-4 h-4 mr-1.5" />Record Payment
            </Button>
          )}
          {canWrite && (
            <div className="relative">
              <Button variant="outline" onClick={() => setShowMigration((v) => !v)}>
                <ArrowRightLeft className="w-4 h-4 mr-1.5" />
                System migration
              </Button>
              {showMigration ? (
                <div className="absolute right-0 top-full mt-1 z-20 min-w-[220px] rounded-lg border border-border bg-white shadow-lg py-1 text-sm">
                  <Link
                    to="/warehouse/opening-balance"
                    className="block px-3 py-2 hover:bg-muted/60"
                    onClick={() => setShowMigration(false)}
                  >
                    Opening balance (stock)
                  </Link>
                  <Link
                    to="/warehouse/uom-matrix"
                    className="block px-3 py-2 hover:bg-muted/60"
                    onClick={() => setShowMigration(false)}
                  >
                    Unit conversion matrix
                  </Link>
                  <Link
                    to="/documents"
                    className="block px-3 py-2 hover:bg-muted/60"
                    onClick={() => setShowMigration(false)}
                  >
                    Document import (quotes → invoice)
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border mb-4">
        {(['customers', 'invoices', 'payments'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors capitalize',
              tab === t
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {/* ── CUSTOMERS TAB ── */}
      {tab === 'customers' && (
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 mb-4">
            <Input
              type="search"
              placeholder="Search customer…"
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              className="w-full sm:w-64"
            />
            {canWrite && (
              <Button variant="outline" onClick={() => setShowAddCustomer(true)}>
                <Plus className="w-4 h-4 mr-1.5" />Add Customer
              </Button>
            )}
          </div>

          <div className="rounded-xl border border-border overflow-hidden shadow-sm border-l-[3px] border-l-sky-400/40 bg-gradient-to-br from-sky-50/55 via-card to-emerald-50/35">
            {custLoading ? (
              <div className="flex justify-center py-10"><Spinner size="md" /></div>
            ) : filteredCustomers.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">
                {customerSearch ? 'No customers match your search.' : 'No customers yet. Import from CSV or add manually.'}
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead className="text-right">Open</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead>Oldest Due</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredCustomers.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <button
                          onClick={() => setSelectedCustomer(c)}
                          className="font-medium text-primary hover:underline text-left"
                        >
                          {c.name}
                        </button>
                      </TableCell>
                      <TableCell className="text-muted-foreground capitalize">{c.customer_type}</TableCell>
                      <TableCell className="text-muted-foreground">{c.contact_number ?? '—'}</TableCell>
                      <TableCell className="text-right">
                        <span className={c.open_invoices > 0 ? 'font-semibold text-amber-600' : 'text-muted-foreground'}>
                          {c.open_invoices}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">
                        {c.total_outstanding > 0
                          ? <span className="text-destructive font-semibold">{formatUSD(c.total_outstanding)}</span>
                          : <span className="text-muted-foreground">—</span>
                        }
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        {c.oldest_due_date ? formatDate(c.oldest_due_date) : '—'}
                      </TableCell>
                      <TableCell>
                        <button
                          onClick={() => setSelectedCustomer(c)}
                          className="text-xs text-primary hover:underline"
                        >
                          Statement
                        </button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}

      {/* ── INVOICES TAB ── */}
      {tab === 'invoices' && (
        <div>
          <p className="mb-3 max-w-2xl rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            Pharma ERP lines store quantity in Lowest Saleable Units (LSU: tablets, ml, etc.). Packing labels (blister /
            box) come from each SKU&apos;s{' '}
            <span className="font-medium text-foreground">unit_conversion_matrix</span> — dashboards rebundle LSU into
            human-readable packs automatically.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={selectCls}>
              <option value="">All statuses</option>
              <option value="due">Due</option>
              <option value="partial">Partial</option>
              <option value="paid">Paid</option>
              <option value="written_off">Written off</option>
            </select>
            <select value={agingFilter} onChange={(e) => setAgingFilter(e.target.value)} className={selectCls}>
              <option value="">All aging</option>
              <option value="0-30 days">0–30 days</option>
              <option value="31-60 days">31–60 days</option>
              <option value="61-90 days">61–90 days</option>
              <option value="90+ days">90+ days</option>
            </select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={selectCls}>
              <option value="">All types</option>
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
              <option value="employee">Employee</option>
              <option value="clinic">Clinic</option>
              <option value="other">Other</option>
            </select>
            <select
              value={paymentBucket}
              onChange={(e) => setPaymentBucket(e.target.value as InvoicePaymentBucket)}
              className={selectCls}
            >
              <option value="">All payment states</option>
              <option value="fully_paid">Fully paid</option>
              <option value="partially_paid">Partially paid</option>
              <option value="overdue">Overdue</option>
            </select>
            <Link
              to="/sales/quick-invoice"
              className="text-xs font-medium text-[#31C48D] hover:underline"
            >
              Fast-sale POS →
            </Link>
            <ExportMenu
              disabled={!invoices.length}
              getExportData={() => ({
                title: 'Invoices register',
                filenameBase: 'invoices',
                headers: ['Invoice #', 'Customer', 'Type', 'Date', 'Currency', 'Total', 'Paid', 'Balance', 'Status', 'Aging'],
                rows: invoices.map((i) => [
                  i.invoice_number,
                  i.customer_name,
                  i.customer_type ?? '',
                  i.invoice_date,
                  i.currency,
                  i.total_amount,
                  i.total_paid,
                  i.balance_due,
                  i.payment_status,
                  i.aging_bucket ?? '',
                ]),
                audit: {
                  tableName: 'invoices',
                  module: 'CRM' as const,
                  resourceLabel: 'Invoices export',
                  recordIds: invoices.map((i) => i.id),
                },
              })}
            />
            {canWrite && (
              <Button variant="outline" size="sm" className="ml-auto" onClick={() => setShowAddInvoice(true)}>
                <Plus className="w-4 h-4 mr-1.5" />Add Invoice
              </Button>
            )}
          </div>

          <div
            className={cn(
              'rounded-xl border border-border bg-card overflow-hidden',
              pharmaErp && 'pharma-dense-invoice-table max-h-[32rem] overflow-y-auto',
            )}
          >
            {invLoading ? (
              <div className="flex justify-center py-10"><Spinner size="md" /></div>
            ) : invoices.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">No invoices match the current filters.</div>
            ) : (
              <Table className={pharmaErp ? 'pharma-dense-grid' : undefined}>
                <TableHeader>
                  <TableRow className={pharmaErp ? 'h-7' : undefined}>
                    {invoiceColumns.map((col) => (
                      <Fragment key={col.id}>
                        <TableHead
                          className={cn(
                            col.align === 'right' && 'text-right',
                            col.align === 'center' && 'text-center',
                          )}
                        >
                          {col.label}
                        </TableHead>
                        {col.id === 'balance' ? <TableHead>Payment progress</TableHead> : null}
                      </Fragment>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((inv) => (
                    <TableRow
                      key={inv.id}
                      className="cursor-pointer"
                      onClick={() => {
                        setSelectedInvoice(selectedInvoice?.id === inv.id ? null : inv)
                        setVoidConfirmId(null)
                      }}
                    >
                      <TableCell className="font-mono font-medium">{inv.invoice_number}</TableCell>
                      <TableCell>{inv.customer_name}</TableCell>
                      <TableCell className="text-muted-foreground text-xs">{formatDate(inv.invoice_date)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatCurrency(inv.total_amount, inv.currency)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-emerald-600">{formatCurrency(inv.total_paid, inv.currency)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums font-semibold text-destructive">
                        {formatCurrency(inv.balance_due, inv.currency)}
                      </TableCell>
                      <TableCell className="min-w-[140px]">
                        <InvoicePaymentProgress
                          total={inv.total_amount}
                          paid={inv.total_paid}
                          currency={inv.currency}
                        />
                      </TableCell>
                      <TableCell className="text-center">
                        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', agingBadgeCls(inv.aging_bucket))}>
                          {inv.aging_bucket}
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize', statusBadgeCls(inv.payment_status))}>
                          {inv.payment_status.replace('_', ' ')}
                        </span>
                      </TableCell>
                      {industryExtensionColumns.map((col) => (
                        <TableCell
                          key={col.id}
                          className={cn(
                            'text-muted-foreground text-xs',
                            col.align === 'right' && 'text-right',
                            col.align === 'center' && 'text-center',
                          )}
                        >
                          —
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          {/* Inline invoice detail */}
          {selectedInvoice && (
            <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">
                  {selectedInvoice.invoice_number} · {selectedInvoice.customer_name}
                </h3>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => { setSelectedInvoice(null); setVoidConfirmId(null) }}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm mb-3">
                <div>
                  <p className="text-xs text-muted-foreground">Date</p>
                  <p>{formatDate(selectedInvoice.invoice_date)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Total</p>
                  <p className="font-mono tabular-nums">{formatCurrency(selectedInvoice.total_amount, selectedInvoice.currency)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Paid</p>
                  <p className="font-mono tabular-nums text-emerald-600">{formatCurrency(selectedInvoice.total_paid, selectedInvoice.currency)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Balance</p>
                  <p className="font-mono tabular-nums font-semibold text-destructive">{formatCurrency(selectedInvoice.balance_due, selectedInvoice.currency)}</p>
                </div>
                {selectedInvoice.sell_note && (
                  <div className="col-span-2 sm:col-span-4">
                    <p className="text-xs text-muted-foreground">Note</p>
                    <p className="text-xs">{selectedInvoice.sell_note}</p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-3 border-t border-border">
                {canWrite && selectedInvoice.payment_status !== 'written_off' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); setEditingInvoice(selectedInvoice) }}
                  >
                    Edit
                  </Button>
                )}
                {isAdmin && !pharmaErp && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive border-destructive/30 hover:bg-destructive/10"
                    onClick={(e) => {
                      e.stopPropagation()
                      if (selectedInvoice.payment_status === 'paid') {
                        setPaidDeleteOverride({ invoiceId: selectedInvoice.id })
                      } else {
                        setDeletingInvoiceId(selectedInvoice.id)
                      }
                    }}
                  >
                    Delete
                  </Button>
                )}
                {pharmaErp && (
                  <p className="w-full text-[11px] text-neutral-600">
                    GxP: invoices cannot be deleted — use a new version or adjustment with reason code in finance
                    tools.
                  </p>
                )}
                {canVoid && selectedInvoice.payment_status !== 'written_off' && (
                  voidConfirmId === selectedInvoice.id ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-destructive font-medium">Void this invoice?</span>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={voidMutation.isPending}
                        onClick={(e) => { e.stopPropagation(); voidMutation.mutate(selectedInvoice.id) }}
                      >
                        {voidMutation.isPending ? 'Voiding…' : 'Confirm Void'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => { e.stopPropagation(); setVoidConfirmId(null) }}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive border-destructive/30 hover:bg-destructive/10"
                      onClick={(e) => { e.stopPropagation(); setVoidConfirmId(selectedInvoice.id) }}
                    >
                      Void
                    </Button>
                  )
                )}
                {canWMRecord && selectedInvoice.balance_due > 0 && (
                  <Button
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); setShowRecordPayment(true) }}
                  >
                    Record Payment
                  </Button>
                )}
              </div>
              <InvoiceLinesPanel
                invoiceId={selectedInvoice.id}
                currency={selectedInvoice.currency}
                pharmaMode={pharmaErp}
              />
            </div>
          )}
        </div>
      )}

      {/* ── PAYMENTS TAB ── */}
      {tab === 'payments' && (
        <div>
          <div className="flex justify-between items-center mb-4">
            <p className="text-sm text-muted-foreground">
              {payments.length} payment record{payments.length !== 1 ? 's' : ''}
            </p>
            {canWMRecord && (
              <Button onClick={() => setShowRecordPayment(true)}>
                <Plus className="w-4 h-4 mr-1.5" />Record Payment
              </Button>
            )}
          </div>

          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {pmtLoading ? (
              <div className="flex justify-center py-10"><Spinner size="md" /></div>
            ) : payments.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">No payments recorded yet.</div>
            ) : (
              <div className="divide-y divide-border">
                {payments.map((p) => {
                  const isExpanded = expandedPaymentId === p.id
                  return (
                    <div key={p.id}>
                      <div
                        className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40 cursor-pointer transition-colors"
                        onClick={() => setExpandedPaymentId(isExpanded ? null : p.id)}
                      >
                        <ChevronRight className={cn('w-4 h-4 text-muted-foreground shrink-0 transition-transform', isExpanded && 'rotate-90')} />

                        <div className="flex-1 min-w-0 grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
                          <div>
                            <p className="text-xs text-muted-foreground">Date</p>
                            <p className="font-medium">{formatDate(p.payment_date)}</p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">Collector</p>
                            <p className="truncate">{p.collector_name ?? '—'}</p>
                          </div>
                          <div className="text-right sm:text-left">
                            <p className="text-xs text-muted-foreground">USD</p>
                            <p className="font-mono tabular-nums">
                              {p.total_amount_usd > 0 ? formatUSD(p.total_amount_usd) : '—'}
                            </p>
                          </div>
                          <div className="hidden sm:block">
                            <p className="text-xs text-muted-foreground">SSP</p>
                            <p className="font-mono tabular-nums">
                              {p.total_amount_ssp > 0 ? formatSSP(p.total_amount_ssp) : '—'}
                            </p>
                          </div>
                          <div className="hidden sm:flex items-end justify-end">
                            <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize', paymentStatusBadgeCls(p.status))}>
                              {p.status}
                            </span>
                          </div>
                        </div>

                        {isAdmin && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0 text-xs h-7 px-2"
                            onClick={(e) => { e.stopPropagation(); setDeletingPaymentId(p.id) }}
                          >
                            Delete
                          </Button>
                        )}
                      </div>

                      {isExpanded && p.invoice_payment_lines.length > 0 && (
                        <div className="bg-muted/30 px-10 py-3 border-t border-border">
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">
                            Allocated invoices
                          </p>
                          <div className="space-y-1">
                            {p.invoice_payment_lines.map((line) => (
                              <div key={line.id} className="flex items-center justify-between text-sm">
                                <span className="font-mono text-muted-foreground">
                                  {line.invoices?.invoice_number ?? line.invoice_id.slice(0, 8)}
                                </span>
                                <span className="font-mono font-medium text-emerald-600">
                                  +{formatCurrency(line.amount_applied, line.currency)}
                                </span>
                              </div>
                            ))}
                          </div>
                          {p.notes && (
                            <p className="mt-2 text-xs text-muted-foreground italic">{p.notes}</p>
                          )}
                          {p.wm_month_sheet && (
                            <p className="mt-1 text-xs text-muted-foreground">Month sheet: {p.wm_month_sheet}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {paidDeleteOverride ? (
        <AdminOverrideModal
          action="delete_paid_invoice"
          targetType="invoice"
          targetId={paidDeleteOverride.invoiceId}
          title="Delete paid invoice — gridlock"
          description="Paid invoices cannot be deleted without an admin security override. This action is logged permanently."
          onClose={() => setPaidDeleteOverride(null)}
          onApproved={(overrideId) => {
            deletePaidInvoiceMutation.mutate({
              invoiceId: paidDeleteOverride.invoiceId,
              overrideId,
            })
          }}
        />
      ) : null}
      {deletingInvoiceId && (
        <ConfirmModal
          title="Delete Invoice?"
          confirmLabel="Delete"
          variant="danger"
          isPending={deleteInvoiceMutation.isPending}
          onConfirm={() => deleteInvoiceMutation.mutate(deletingInvoiceId)}
          onCancel={() => setDeletingInvoiceId(null)}
        >
          This invoice will be soft-deleted and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {deletingPaymentId && (
        <ConfirmModal
          title="Delete Payment?"
          confirmLabel="Delete"
          variant="danger"
          isPending={deletePaymentMutation.isPending}
          onConfirm={() => deletePaymentMutation.mutate(deletingPaymentId)}
          onCancel={() => setDeletingPaymentId(null)}
        >
          This payment will be soft-deleted and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {showAddCustomer   && <AddCustomerModal   onClose={() => setShowAddCustomer(false)} />}
      {showAddInvoice    && <AddInvoiceModal    onClose={() => setShowAddInvoice(false)} />}
      {showRecordPayment && <RecordPaymentModal onClose={() => setShowRecordPayment(false)} />}
      {editingInvoice    && <EditInvoiceModal   invoice={editingInvoice} onClose={() => setEditingInvoice(null)} />}
      {selectedCustomer  && (
        <CustomerStatementModal
          customer={selectedCustomer}
          onClose={() => setSelectedCustomer(null)}
        />
      )}
    </div>
  )
}
