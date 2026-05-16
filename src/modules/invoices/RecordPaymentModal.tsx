import { useState, useMemo } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import { useAllCustomers } from './useCustomers'
import { useCustomerInvoices } from './useInvoices'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useForexStore } from '../../store/useForexStore'
import { roleReceivesCustodyCash } from '../../core/collections/custodyFromCollection'
import { formatUSD, formatSSP, formatDate, formatCurrency, todayISO, currentMonthLabel } from '../../lib/utils'
import type { InvoiceAging } from '../../types'

interface Props { onClose: () => void }

type Step = 1 | 2 | 3 | 4

export default function RecordPaymentModal({ onClose }: Props) {
  const { user, profile } = useAuth()
  const forexRate = useForexStore((s) => s.forexRate)

  const [step,          setStep]          = useState<Step>(1)
  const [customerId,    setCustomerId]    = useState('')
  const [customerSearch, setCustomerSearch] = useState('')
  const [paymentDate,   setPaymentDate]   = useState(todayISO())
  const [monthSheet,    setMonthSheet]    = useState(`Due sales ${new Date().toLocaleString('en-US', { month: 'long' })} ${new Date().getFullYear()}`)
  const [collectorName, setCollectorName] = useState('')
  const [notes,         setNotes]         = useState('')
  const [allocations,   setAllocations]   = useState<Record<string, string>>({})
  const [quickFill,     setQuickFill]     = useState('')
  const [showConfirm,   setShowConfirm]   = useState(false)

  const { data: customers = [] }                         = useAllCustomers()
  const { data: openInvoices = [], isLoading: invLoading } = useCustomerInvoices(customerId || undefined)

  const filteredCustomers = useMemo(() =>
    customers.filter((c) =>
      !customerSearch || c.name.toLowerCase().includes(customerSearch.toLowerCase())
    ),
    [customers, customerSearch]
  )

  const selectedCustomer = customers.find((c) => c.id === customerId)

  // Invoices sorted oldest first
  const sortedInvoices = useMemo(
    () => [...openInvoices].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date)),
    [openInvoices]
  )

  function autoFill() {
    const total = parseFloat(quickFill) || 0
    if (total <= 0) return
    let remaining = total
    const newAllocations: Record<string, string> = {}
    for (const inv of sortedInvoices) {
      if (remaining <= 0) break
      const apply = Math.min(inv.balance_due, remaining)
      newAllocations[inv.id] = apply.toFixed(2)
      remaining = parseFloat((remaining - apply).toFixed(2))
    }
    setAllocations(newAllocations)
  }

  function allocationFor(inv: InvoiceAging) {
    return parseFloat(allocations[inv.id] || '0')
  }

  const totalUSD = sortedInvoices
    .filter((i) => i.currency === 'USD')
    .reduce((s, i) => s + allocationFor(i), 0)

  const totalSSP = sortedInvoices
    .filter((i) => i.currency === 'SSP')
    .reduce((s, i) => s + allocationFor(i), 0)

  const totalApplied = totalUSD + totalSSP

  const lines = sortedInvoices
    .filter((i) => allocationFor(i) > 0)
    .map((i) => ({
      invoice_id:     i.id,
      amount_applied: allocationFor(i),
      currency:       i.currency,
    }))

  // Validation per invoice: can't overpay
  function allocationValid(inv: InvoiceAging) {
    const a = allocationFor(inv)
    return a >= 0 && a <= inv.balance_due
  }
  const anyOverApplied = sortedInvoices.some((i) => !allocationValid(i))

  const mutation = useMutation({
    mutationFn: async () => {
      if (lines.length === 0) throw new Error('No amounts entered')
      const uid = user?.id
      if (!uid) throw new Error('You must be signed in to record a payment.')
      const { data: paymentId, error } = await supabase.rpc('apply_invoice_payment', {
        p_payment_date:     paymentDate,
        p_collected_by:     uid,
        p_collector_name:   collectorName || '',
        p_total_amount_usd: totalUSD,
        p_total_amount_ssp: totalSSP,
        p_notes:            notes || '',
        p_wm_month_sheet:   monthSheet || '',
        p_lines:            lines,
      })
      if (error) throw error

      if (roleReceivesCustodyCash(profile?.app_role) && (totalUSD > 0 || totalSSP > 0)) {
        const { error: cErr } = await supabase.rpc('receive_cash_from_erp', {
          p_profile_id:      uid,
          p_amount_usd:      totalUSD,
          p_amount_ssp:      totalSSP,
          p_collection_date: paymentDate,
          p_forex_rate:      forexRate ?? 1,
          p_skip_cashbook:   true,
        })
        if (cErr) throw cErr
      }

      return paymentId
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.summary(currentMonthLabel()) })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      queryClient.invalidateQueries({ queryKey: ['wm_due_collections_month'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.dueCollections.all() })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
      }
      toast.success('Payment recorded.')
      onClose()
    },
  })

  // ── Step renderers ──

  function renderStep1() {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-600">Search and select the customer making the payment.</p>
        <input
          type="search"
          placeholder="Search customer…"
          value={customerSearch}
          onChange={(e) => setCustomerSearch(e.target.value)}
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          autoFocus
        />
        <div className="max-h-64 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-100">
          {filteredCustomers.length === 0 ? (
            <p className="px-4 py-3 text-sm text-gray-400">No customers found</p>
          ) : (
            filteredCustomers.map((c) => (
              <button
                key={c.id}
                onClick={() => { setCustomerId(c.id); setAllocations({}) }}
                className={`w-full flex items-center justify-between px-4 py-3 text-sm text-left hover:bg-gray-50 transition-colors ${
                  customerId === c.id ? 'bg-blue-50' : ''
                }`}
              >
                <div>
                  <p className="font-medium text-gray-900">{c.name}</p>
                  <p className="text-xs text-gray-400 capitalize">
                    {c.customer_type}{c.contact_number ? ` · ${c.contact_number}` : ''}
                  </p>
                </div>
                {customerId === c.id && (
                  <svg className="w-4 h-4 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    )
  }

  function renderStep2() {
    return (
      <div className="space-y-4">
        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-sm text-blue-800">
          Customer: <strong>{selectedCustomer?.name}</strong>
        </div>

        {invLoading ? (
          <p className="text-sm text-gray-400">Loading invoices…</p>
        ) : sortedInvoices.length === 0 ? (
          <p className="text-sm text-amber-600">No open invoices for this customer.</p>
        ) : (
          <>
            {/* Quick fill */}
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={quickFill}
                onChange={(e) => setQuickFill(e.target.value)}
                placeholder="Total to distribute…"
                className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
              />
              <button
                onClick={autoFill}
                className="rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 whitespace-nowrap"
              >
                Auto-fill oldest first
              </button>
            </div>

            {/* Invoice table */}
            <div className="rounded-lg border border-gray-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-xs font-medium text-gray-500">
                    <th className="px-3 py-2 text-left">Invoice</th>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                    <th className="px-3 py-2 text-right">Apply</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {sortedInvoices.map((inv) => {
                    const overApplied = !allocationValid(inv)
                    return (
                      <tr key={inv.id} className={overApplied ? 'bg-red-50' : ''}>
                        <td className="px-3 py-2">
                          <p className="font-mono font-medium text-gray-900">{inv.invoice_number}</p>
                          <p className="text-xs text-gray-400">{inv.payment_status}</p>
                        </td>
                        <td className="px-3 py-2 text-gray-500 text-xs">{formatDate(inv.invoice_date)}</td>
                        <td className="px-3 py-2 text-right font-mono">
                          {formatCurrency(inv.balance_due, inv.currency)}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            max={inv.balance_due}
                            step="0.01"
                            value={allocations[inv.id] ?? ''}
                            onChange={(e) => setAllocations((prev) => ({ ...prev, [inv.id]: e.target.value }))}
                            className={`w-24 rounded-md border px-2 py-1 text-sm text-right focus:outline-none ${
                              overApplied ? 'border-red-400 bg-red-50' : 'border-gray-300 focus:border-blue-500'
                            }`}
                            placeholder="0.00"
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Totals */}
            <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-3 space-y-1 text-sm">
              {totalUSD > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Total USD applied</span>
                  <span className="font-mono font-medium">{formatUSD(totalUSD)}</span>
                </div>
              )}
              {totalSSP > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Total SSP applied</span>
                  <span className="font-mono font-medium">{formatSSP(totalSSP)}</span>
                </div>
              )}
              {totalApplied === 0 && (
                <p className="text-gray-400 text-xs">Enter amounts above or use auto-fill.</p>
              )}
            </div>

            {anyOverApplied && (
              <p className="text-sm text-red-600">Amount applied cannot exceed invoice balance.</p>
            )}
          </>
        )}
      </div>
    )
  }

  function renderStep3() {
    return (
      <div className="space-y-4">
        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-sm text-blue-800">
          {selectedCustomer?.name} — {formatUSD(totalUSD)}{totalSSP > 0 ? ` + ${formatSSP(totalSSP)}` : ''}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Payment Date *</label>
          <input
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">WM Month Sheet Reference</label>
          <input
            type="text"
            value={monthSheet}
            onChange={(e) => setMonthSheet(e.target.value)}
            placeholder="e.g. Due sales May 2026"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Collector Name</label>
          <input
            type="text"
            value={collectorName}
            onChange={(e) => setCollectorName(e.target.value)}
            placeholder="e.g. Hope Medic 02/05/26"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
          <p className="text-xs text-gray-400 mt-1">Use WM sheet format: "Customer Name DD/MM/YY"</p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>
    )
  }

  function renderStep4() {
    const settledInvoices = lines.filter((l) => {
      const inv = sortedInvoices.find((i) => i.id === l.invoice_id)
      return inv && l.amount_applied >= inv.balance_due
    })
    const partialInvoices = lines.filter((l) => {
      const inv = sortedInvoices.find((i) => i.id === l.invoice_id)
      return inv && l.amount_applied < inv.balance_due
    })

    return (
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 border border-gray-200 p-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-500">Customer</span>
            <span className="font-medium">{selectedCustomer?.name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Date</span>
            <span>{formatDate(paymentDate)}</span>
          </div>
          {totalUSD > 0 && (
            <div className="flex justify-between">
              <span className="text-gray-500">USD Payment</span>
              <span className="font-mono font-semibold text-green-700">{formatUSD(totalUSD)}</span>
            </div>
          )}
          {totalSSP > 0 && (
            <div className="flex justify-between">
              <span className="text-gray-500">SSP Payment</span>
              <span className="font-mono font-semibold text-green-700">{formatSSP(totalSSP)}</span>
            </div>
          )}
          {monthSheet && (
            <div className="flex justify-between">
              <span className="text-gray-500">Sheet ref</span>
              <span className="text-xs">{monthSheet}</span>
            </div>
          )}
          {collectorName && (
            <div className="flex justify-between">
              <span className="text-gray-500">Collector</span>
              <span className="text-xs">{collectorName}</span>
            </div>
          )}
        </div>

        {roleReceivesCustodyCash(profile?.app_role) && (totalUSD > 0 || totalSSP > 0) && (
          <p className="text-xs text-blue-900 bg-blue-50 border border-blue-100 rounded-md px-3 py-2">
            As wholesale manager or admin, confirming will also increase your <strong>cash in hand</strong> for handover to the accounting assistant. Cashbook lines for this payment are created by the invoice payment process — only custody is updated here.
          </p>
        )}

        {settledInvoices.length > 0 && (
          <div>
            <p className="text-xs font-medium text-green-600 uppercase tracking-wide mb-1">Fully settled</p>
            <div className="space-y-1">
              {settledInvoices.map((l) => {
                const inv = sortedInvoices.find((i) => i.id === l.invoice_id)!
                return (
                  <div key={l.invoice_id} className="flex justify-between text-sm rounded-md bg-green-50 px-3 py-1.5">
                    <span className="font-mono">{inv.invoice_number}</span>
                    <span className="text-green-700 font-medium">{formatCurrency(l.amount_applied, l.currency)}</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {partialInvoices.length > 0 && (
          <div>
            <p className="text-xs font-medium text-amber-600 uppercase tracking-wide mb-1">Partially paid</p>
            <div className="space-y-1">
              {partialInvoices.map((l) => {
                const inv = sortedInvoices.find((i) => i.id === l.invoice_id)!
                return (
                  <div key={l.invoice_id} className="flex justify-between text-sm rounded-md bg-amber-50 px-3 py-1.5">
                    <span className="font-mono">{inv.invoice_number}</span>
                    <div className="text-right">
                      <span className="text-amber-700 font-medium">{formatCurrency(l.amount_applied, l.currency)}</span>
                      <span className="text-xs text-gray-400 ml-1">
                        (bal: {formatCurrency(inv.balance_due - l.amount_applied, l.currency)})
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        <p className="text-xs text-amber-700">
          This will update invoice balances and record cash_usd IN + due_usd OUT entries in the cashbook.
        </p>

        {mutation.error && (
          <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(mutation.error)}</p>
        )}
      </div>
    )
  }

  const STEP_LABELS = ['Customer', 'Allocate', 'Details', 'Confirm']

  const canNext: Record<Step, boolean> = {
    1: !!customerId,
    2: totalApplied > 0 && !anyOverApplied && lines.length > 0,
    3: !!paymentDate,
    4: true,
  }

  function handleNext() {
    if (step < 4) setStep((s) => (s + 1) as Step)
    else setShowConfirm(true)
  }

  return (
    <>
      <Modal
        title="Record Invoice Payment"
        onClose={onClose}
        wide
        footer={
          <>
            <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">
              Cancel
            </button>
            {step > 1 && (
              <button
                onClick={() => setStep((s) => (s - 1) as Step)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
              >
                Back
              </button>
            )}
            <button
              onClick={handleNext}
              disabled={!canNext[step] || mutation.isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {step < 4 ? 'Next →' : 'Review & Confirm'}
            </button>
          </>
        }
      >
        {/* Step indicator */}
        <div className="flex items-center gap-1 mb-5">
          {STEP_LABELS.map((label, i) => {
            const n = (i + 1) as Step
            const active = n === step
            const done = n < step
            return (
              <div key={i} className="flex items-center gap-1">
                {i > 0 && <div className={`h-px flex-1 min-w-[16px] ${done ? 'bg-blue-500' : 'bg-gray-200'}`} />}
                <div className={`flex items-center gap-1.5 text-xs font-medium ${
                  active ? 'text-blue-700' : done ? 'text-gray-500' : 'text-gray-300'
                }`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${
                    active ? 'bg-blue-600 text-white' : done ? 'bg-gray-400 text-white' : 'bg-gray-200 text-gray-400'
                  }`}>
                    {done ? '✓' : n}
                  </span>
                  <span className="hidden sm:block">{label}</span>
                </div>
              </div>
            )
          })}
        </div>

        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
        {step === 4 && renderStep4()}
      </Modal>

      {showConfirm && (
        <ConfirmModal
          title="Apply Payment"
          confirmLabel="Confirm & Apply"
          isPending={mutation.isPending}
          onConfirm={() => mutation.mutate()}
          onCancel={() => setShowConfirm(false)}
        >
          <p className="text-sm text-gray-600">
            Apply {formatUSD(totalUSD)}{totalSSP > 0 ? ` + ${formatSSP(totalSSP)}` : ''} to{' '}
            <strong>{selectedCustomer?.name}</strong> across {lines.length} invoice(s)?
          </p>
          <p className="text-xs text-amber-600 mt-2">
            This will write cashbook entries and cannot be undone without admin access.
          </p>
        </ConfirmModal>
      )}
    </>
  )
}
