import { useEffect } from 'react'
import { useCustomerAllInvoices } from './useInvoices'
import ProvisionPortalAccessButton from '@/modules/finance/ProvisionPortalAccessButton'
import { formatUSD, formatDate, formatCurrency } from '../../lib/utils'
import type { CustomerOutstanding } from '../../types'

interface Props {
  customer: CustomerOutstanding
  onClose: () => void
}

function statusColor(s: string) {
  if (s === 'paid') return 'text-green-600'
  if (s === 'partial') return 'text-amber-600'
  return 'text-red-600'
}

function statusLabel(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export default function CustomerStatementModal({ customer, onClose }: Props) {
  const { data: invoices = [], isLoading } = useCustomerAllInvoices(customer.id)

  useEffect(() => {
    const handle = () => onClose()
    document.addEventListener('app:escape', handle)
    return () => document.removeEventListener('app:escape', handle)
  }, [onClose])

  const totalOutstanding = invoices
    .filter((i) => i.payment_status !== 'paid' && i.payment_status !== 'written_off')
    .reduce((s, i) => s + (i.balance_due ?? 0), 0)

  return (
    <div className="statement-overlay fixed inset-0 z-50 flex">
      <div data-statement-backdrop className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div data-statement-panel className="relative ml-auto flex flex-col bg-white dark:bg-gray-900 shadow-2xl w-full max-w-2xl h-full overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{customer.name}</h2>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
              {customer.customer_type}{customer.contact_number ? ` · ${customer.contact_number}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <ProvisionPortalAccessButton
              customerId={customer.id}
              customerName={customer.name}
              contactNumber={customer.contact_number}
            />
            <button
              onClick={() => window.print()}
              className="rounded-md border border-gray-300 dark:border-gray-600 px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Print / PDF
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-2xl leading-none">&times;</button>
          </div>
        </div>

        {/* Summary bar */}
        <div className="px-6 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex gap-6 text-sm shrink-0">
          <div>
            <span className="text-gray-500 dark:text-gray-400">Open invoices: </span>
            <span className="font-semibold text-gray-900 dark:text-gray-100">{customer.open_invoices}</span>
          </div>
          <div>
            <span className="text-gray-500 dark:text-gray-400">Total outstanding: </span>
            <span className="font-semibold text-red-600 dark:text-red-400">{formatUSD(totalOutstanding)}</span>
          </div>
        </div>

        {/* Invoices list */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {isLoading ? (
            <p className="text-sm text-gray-400 dark:text-gray-500">Loading…</p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-gray-400 dark:text-gray-500">No invoices found for this customer.</p>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-gray-900 dark:text-gray-100">{inv.invoice_number}</span>
                    <span className="text-xs text-gray-400 dark:text-gray-500">{formatDate(inv.invoice_date)}</span>
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    <span className="text-gray-500 dark:text-gray-400">{formatCurrency(inv.total_amount, inv.currency)} total</span>
                    <span className={`font-semibold ${statusColor(inv.payment_status)}`}>
                      {statusLabel(inv.payment_status)}
                    </span>
                  </div>
                </div>

                <div className="px-4 py-3 text-sm bg-white dark:bg-gray-900">
                  <div className="grid grid-cols-3 gap-4 mb-2">
                    <div>
                      <p className="text-xs text-gray-400 dark:text-gray-500">Total</p>
                      <p className="font-mono font-medium text-gray-900 dark:text-gray-100">{formatCurrency(inv.total_amount, inv.currency)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 dark:text-gray-500">Paid</p>
                      <p className="font-mono font-medium text-green-600 dark:text-green-400">{formatCurrency(inv.total_paid, inv.currency)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 dark:text-gray-500">Balance</p>
                      <p className={`font-mono font-semibold ${(inv.balance_due ?? 0) > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400 dark:text-gray-500'}`}>
                        {formatCurrency(inv.balance_due ?? 0, inv.currency)}
                      </p>
                    </div>
                  </div>

                  {inv.sell_note && (
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">{inv.sell_note}</p>
                  )}

                  {inv.invoice_payment_lines.length > 0 && (
                    <div className="mt-2 border-t border-gray-100 dark:border-gray-700 pt-2 space-y-1">
                      <p className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1">Payments</p>
                      {inv.invoice_payment_lines.map((line) => (
                        <div key={line.id} className="flex items-center justify-between text-xs text-gray-600 dark:text-gray-400">
                          <span>
                            {line.invoice_payments ? formatDate(line.invoice_payments.payment_date) : '—'}
                            {line.invoice_payments?.collector_name ? ` · ${line.invoice_payments.collector_name}` : ''}
                            {line.invoice_payments?.wm_month_sheet ? ` · ${line.invoice_payments.wm_month_sheet}` : ''}
                          </span>
                          <span className="font-mono text-green-600 dark:text-green-400 font-medium">
                            +{formatCurrency(line.amount_applied, line.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer total */}
        <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 shrink-0">
          <div className="flex justify-between text-sm font-semibold">
            <span className="text-gray-700 dark:text-gray-200">Total Outstanding</span>
            <span className="text-red-600 dark:text-red-400">{formatUSD(totalOutstanding)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
