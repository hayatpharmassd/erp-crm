import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import { useAllCustomers } from './useCustomers'
import { useAuth } from '../../hooks/useAuth'
import { wholesaleDb } from '../../lib/wholesaleDb'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { todayISO } from '../../lib/utils'
import InvoiceLinesEditor from './InvoiceLinesEditor'
import { saveInvoiceLines } from './saveInvoiceLines'
import { sumLineTotals } from './invoiceLineMath'
import type { InvoiceLineDraft } from './invoiceLineTypes'

interface Props { onClose: () => void }

export default function AddInvoiceModal({ onClose }: Props) {
  const { user } = useAuth()
  const { data: customers = [] } = useAllCustomers()

  const [customerId, setCustomerId] = useState('')
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [invoiceDate, setInvoiceDate] = useState(todayISO())
  const [dueDate, setDueDate] = useState('')
  const [headerTotal, setHeaderTotal] = useState('')
  const [totalPaid, setTotalPaid] = useState('0')
  const [currency, setCurrency] = useState<'USD' | 'SSP'>('USD')
  const [paymentTerms, setPaymentTerms] = useState<'cash' | 'credit' | 'partial'>('credit')
  const [sellNote, setSellNote] = useState('')
  const [lines, setLines] = useState<InvoiceLineDraft[]>([])

  const linesTotal = sumLineTotals(lines.filter((l) => l.sku_id))

  const mutation = useMutation({
    mutationFn: async () => {
      const fromLines = lines.filter((l) => l.sku_id).length > 0
      const amount = fromLines ? linesTotal : parseFloat(headerTotal)
      const paid = parseFloat(totalPaid) || 0
      if (!customerId) throw new Error('Select a customer')
      if (!invoiceNumber.trim()) throw new Error('Invoice number required')
      if (!amount || amount <= 0) throw new Error('Add line items or enter a header total')

      const status = paid >= amount ? 'paid' : paid > 0 ? 'partial' : 'due'

      const { data: inv, error } = await wholesaleDb
        .from('invoices')
        .insert({
          customer_id: customerId,
          invoice_number: invoiceNumber.trim(),
          invoice_date: invoiceDate,
          due_date: dueDate || null,
          total_amount: amount,
          total_paid: paid,
          payment_status: status,
          payment_terms: paymentTerms,
          currency,
          sell_note: sellNote.trim() || null,
          source: 'manual',
          created_by: user?.id ?? null,
        })
        .select('id')
        .single()

      if (error) throw error
      if (fromLines && inv?.id) await saveInvoiceLines(inv.id, lines)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      toast.success('Invoice added.')
      onClose()
    },
  })

  return (
    <Modal
      title="Add Invoice"
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving…' : 'Add Invoice'}
          </button>
        </>
      }
    >
      <div className="space-y-4 max-h-[70vh] overflow-y-auto">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="block text-sm font-medium mb-1">Customer *</label>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm">
              <option value="">Select…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Invoice # *</label>
            <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Payment terms</label>
            <select value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value as typeof paymentTerms)} className="w-full rounded-lg border px-3 py-2 text-sm">
              <option value="cash">Cash</option>
              <option value="credit">Credit</option>
              <option value="partial">Partial</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Date *</label>
            <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Due date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Currency</label>
            <select value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'SSP')} className="w-full rounded-lg border px-3 py-2 text-sm">
              <option value="USD">USD</option>
              <option value="SSP">SSP</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Paid</label>
            <input type="number" min="0" step="0.01" value={totalPaid} onChange={(e) => setTotalPaid(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
          </div>
          {lines.length === 0 ? (
            <div className="col-span-2">
              <label className="block text-sm font-medium mb-1">Header total (no lines)</label>
              <input type="number" min="0" step="0.01" value={headerTotal} onChange={(e) => setHeaderTotal(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
            </div>
          ) : null}
        </div>

        <InvoiceLinesEditor lines={lines} onChange={setLines} />

        <div>
          <label className="block text-sm font-medium mb-1">Note</label>
          <textarea value={sellNote} onChange={(e) => setSellNote(e.target.value)} rows={2} className="w-full rounded-lg border px-3 py-2 text-sm" />
        </div>

        {mutation.error ? <p className="text-sm text-red-600">{String(mutation.error)}</p> : null}
      </div>
    </Modal>
  )
}
