import { useState, useMemo } from 'react'
import Modal from '../../components/ui/Modal'
import { useAddDueCollection } from './useAddDueCollection'
import { useEditDueCollection } from './useEditDueCollection'
import { useAllCustomers } from '../../modules/invoices/useCustomers'
import { useCustomers } from '../../modules/invoices/useCustomers'
import { useCustomerInvoices } from '../../modules/invoices/useInvoices'
import InvoiceCustomerSearchField from '../../modules/invoices/InvoiceCustomerSearchField'
import { todayISO, formatCurrency, formatDate } from '../../lib/utils'
import type { DueCollection } from '../../types'

interface Props {
  onClose: () => void
  initialData?: DueCollection
}

export default function NewDueCollectionModal({ onClose, initialData }: Props) {
  const addMutation = useAddDueCollection()
  const editMutation = useEditDueCollection(initialData!)
  const isEdit = !!initialData
  const readOnly = !!(initialData?.invoice_payment_id)
  const { data: customers = [] } = useAllCustomers()
  const { data: customersOutstanding = [] } = useCustomers()

  const [date, setDate] = useState(initialData?.date ?? todayISO())
  const [customer, setCustomer] = useState(initialData?.customer_name ?? '')
  const [customerId, setCustomerId] = useState(initialData?.customer_id ?? '')
  const [amtUSD, setAmtUSD] = useState(String(initialData?.amount_usd ?? ''))
  const [amtSSP, setAmtSSP] = useState(String(initialData?.amount_ssp ?? ''))
  const [type, setType] = useState(initialData?.collection_type ?? '')
  const [notes, setNotes] = useState(initialData?.notes ?? '')

  const { data: openInvoices = [] } = useCustomerInvoices(customerId || undefined)

  const outstandingById = useMemo(
    () => new Map(customersOutstanding.map((c) => [c.id, c.total_outstanding])),
    [customersOutstanding],
  )
  const linkedOutstanding = customerId ? outstandingById.get(customerId) : undefined

  const isPending = isEdit ? editMutation.isPending : addMutation.isPending

  const willApplyToInvoices =
    !isEdit &&
    !readOnly &&
    !!customerId.trim() &&
    (parseFloat(amtUSD) > 0 || parseFloat(amtSSP) > 0)

  const submit = () => {
    if (readOnly) return
    if (!customer.trim()) return
    if (isEdit && initialData) {
      editMutation.mutate(
        {
          id: initialData.id,
          date,
          customer_name: customer.trim(),
          customer_id: customerId || null,
          amount_usd: parseFloat(amtUSD) || 0,
          amount_ssp: parseFloat(amtSSP) || 0,
          collection_type: type || null,
          notes: notes || null,
        },
        { onSuccess: onClose },
      )
    } else {
      addMutation.mutate(
        {
          date,
          customer_name: customer.trim(),
          customer_id: customerId || null,
          amount_usd: parseFloat(amtUSD) || 0,
          amount_ssp: parseFloat(amtSSP) || 0,
          collection_type: type || undefined,
          notes: notes || undefined,
        },
        { onSuccess: onClose },
      )
    }
  }

  return (
    <Modal
      title={isEdit ? 'Edit Due Collection' : 'New Due Collection'}
      onClose={onClose}
      footer={
        readOnly ? (
          <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Close</button>
        ) : (
          <>
            <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
            <button type="button" onClick={submit} disabled={isPending} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
              {isPending ? 'Saving…' : 'Save'}
            </button>
          </>
        )}
    >
      <div className="space-y-4">
        {readOnly && (
          <p className="rounded bg-muted border border-border px-3 py-2 text-xs text-muted-foreground">
            This row was created automatically from an <strong>invoice payment</strong>. It cannot be edited here; adjust or void the payment from the Invoices module if corrections are needed.
          </p>
        )}
        {isEdit && !readOnly && <p className="rounded bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-700">Editing this record will create an audit log entry.</p>}
        {!isEdit && (
          <p className="rounded bg-muted/50 border border-border px-3 py-2 text-xs text-muted-foreground">
            Choose an <strong>invoice client</strong> when this cash should reduce open invoices (oldest invoices first, same engine as <strong>Record Invoice Payment</strong>). Leave the client unset for field-only cash that does not hit the invoice module.
          </p>
        )}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={readOnly}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>

        <InvoiceCustomerSearchField
          customers={customers}
          valueId={customerId}
          disabled={readOnly}
          label="Invoice client (optional)"
          onChange={(id, c) => {
            setCustomerId(id)
            if (c) setCustomer(c.name)
            else if (!isEdit) setCustomer('')
          }}
        />
        {customerId && linkedOutstanding !== undefined && (
          <p className="text-xs text-muted-foreground -mt-2">
            Open invoice balance (all currencies): <span className="font-mono font-medium text-destructive">${linkedOutstanding.toFixed(2)}</span> USD equiv. total
          </p>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Customer / payer name</label>
          <input type="text" value={customer} disabled={readOnly || (!!customerId && !isEdit)} onChange={(e) => {
            const v = e.target.value
            setCustomer(v)
            if (customerId) {
              const c = customers.find((x) => x.id === customerId)
              if (!c || v.trim() !== c.name) setCustomerId('')
            }
          }} placeholder="Who paid (required)"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500 disabled:bg-muted" />
          <p className="text-xs text-muted-foreground mt-1">
            {customerId && !isEdit
              ? 'Locked to the selected invoice client; clear the client above to type a different name.'
              : 'If you change the name away from a linked client, the invoice link is cleared.'}
          </p>
        </div>

        {willApplyToInvoices && (
          <div className="rounded-lg border border-purple-200 bg-purple-50/80 dark:border-purple-900 dark:bg-purple-950/30 px-3 py-2 text-xs text-purple-900 dark:text-purple-200 space-y-1">
            <p className="font-medium">This save will apply to open invoices (FIFO) and sync with the Invoices module.</p>
            {openInvoices.length === 0 ? (
              <p className="text-amber-800 dark:text-amber-200">No open invoices for this client — you cannot save non-zero amounts with this client selected.</p>
            ) : (
              <ul className="max-h-28 overflow-y-auto space-y-0.5 font-mono text-[11px]">
                {openInvoices.slice(0, 8).map((inv) => (
                  <li key={inv.id}>
                    {inv.invoice_number} · {formatDate(inv.invoice_date)} · {formatCurrency(inv.balance_due, inv.currency)}
                  </li>
                ))}
                {openInvoices.length > 8 && <li>…and {openInvoices.length - 8} more</li>}
              </ul>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Amount (USD)</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={amtUSD} disabled={readOnly} onChange={(e) => setAmtUSD(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Amount (SSP)</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={amtSSP} disabled={readOnly} onChange={(e) => setAmtSSP(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Collection Type</label>
          <input type="text" value={type} disabled={readOnly} onChange={(e) => setType(e.target.value)} placeholder="e.g. Cash, Cheque…"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea rows={2} value={notes} disabled={readOnly} onChange={(e) => setNotes(e.target.value)} placeholder="Optional…"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none" />
        </div>
        {addMutation.error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(addMutation.error)}</p>}
        {editMutation.error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(editMutation.error)}</p>}
      </div>
    </Modal>
  )
}
