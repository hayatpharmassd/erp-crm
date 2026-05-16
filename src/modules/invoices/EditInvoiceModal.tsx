import { useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import { useAllCustomers } from './useCustomers'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { InvoiceAging } from '../../types'
import InvoiceLinesEditor from './InvoiceLinesEditor'
import { fetchInvoiceLines, saveInvoiceLines } from './saveInvoiceLines'
import { sumLineTotals } from './invoiceLineMath'
import type { InvoiceLineDraft } from './invoiceLineTypes'
import { linesExceedDiscountGridlock } from '@/lib/commercial/gridlock'
import AdminOverrideModal from '@/components/commercial/AdminOverrideModal'

interface Props {
  invoice: InvoiceAging
  onClose: () => void
}

export default function EditInvoiceModal({ invoice, onClose }: Props) {
  const { data: customers = [] } = useAllCustomers()

  const [customerId, setCustomerId] = useState(invoice.customer_id)
  const [invoiceNumber, setInvoiceNumber] = useState(invoice.invoice_number)
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoice_date)
  const [headerTotal, setHeaderTotal] = useState(String(invoice.total_amount))
  const [sellNote, setSellNote] = useState(invoice.sell_note ?? '')
  const [lines, setLines] = useState<InvoiceLineDraft[]>([])
  const [linesLoaded, setLinesLoaded] = useState(false)
  const [showDiscountOverride, setShowDiscountOverride] = useState(false)

  useEffect(() => {
    fetchInvoiceLines(invoice.id)
      .then((rows) => {
        setLines(rows)
        if (rows.length > 0) setHeaderTotal(String(sumLineTotals(rows)))
      })
      .catch(() => setLines([]))
      .finally(() => setLinesLoaded(true))
  }, [invoice.id])

  const linesTotal = sumLineTotals(lines.filter((l) => l.sku_id))

  const runSave = () => mutation.mutate()

  const mutation = useMutation({
    mutationFn: async () => {
      const fromLines = lines.filter((l) => l.sku_id).length > 0
      const amount = fromLines ? linesTotal : parseFloat(headerTotal)
      if (!customerId) throw new Error('Select a customer')
      if (!invoiceNumber.trim()) throw new Error('Invoice number required')
      if (!amount || amount <= 0) throw new Error('Enter a valid amount')
      if (amount < invoice.total_paid) throw new Error(`Amount cannot be less than paid (${invoice.total_paid})`)

      const newStatus =
        invoice.total_paid >= amount ? 'paid' : invoice.total_paid > 0 ? 'partial' : 'due'

      const { error } = await supabase
        .from('invoices')
        .update({
          customer_id: customerId,
          invoice_number: invoiceNumber.trim(),
          invoice_date: invoiceDate,
          total_amount: amount,
          payment_status: newStatus,
          sell_note: sellNote.trim() || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', invoice.id)
      if (error) throw error

      if (fromLines) await saveInvoiceLines(invoice.id, lines)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: ['invoice_lines', invoice.id] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      toast.success('Invoice updated.')
      onClose()
    },
  })

  function handleSave() {
    if (linesExceedDiscountGridlock(lines)) {
      setShowDiscountOverride(true)
      return
    }
    runSave()
  }

  return (
  <>
    {showDiscountOverride ? (
      <AdminOverrideModal
        action="discount_over_10"
        targetType="invoice"
        targetId={invoice.id}
        title="Line discount gridlock"
        description="One or more lines exceed 10% discount. Admin override required to save."
        onClose={() => setShowDiscountOverride(false)}
        onApproved={() => {
          setShowDiscountOverride(false)
          runSave()
        }}
      />
    ) : null}
    <Modal
      title={`Edit — ${invoice.invoice_number}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
          <button
            type="button"
            onClick={handleSave}
            disabled={mutation.isPending || !linesLoaded}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4 max-h-[70vh] overflow-y-auto">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="block text-sm font-medium mb-1">Customer</label>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm">
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Invoice #</label>
            <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Date</label>
            <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
          </div>
          {lines.length === 0 ? (
            <div>
              <label className="block text-sm font-medium mb-1">Total</label>
              <input type="number" value={headerTotal} onChange={(e) => setHeaderTotal(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm" />
            </div>
          ) : null}
        </div>

        {linesLoaded ? <InvoiceLinesEditor lines={lines} onChange={setLines} /> : <p className="text-sm text-muted-foreground">Loading lines…</p>}

        <div>
          <label className="block text-sm font-medium mb-1">Note</label>
          <textarea value={sellNote} onChange={(e) => setSellNote(e.target.value)} rows={2} className="w-full rounded-lg border px-3 py-2 text-sm" />
        </div>

        {mutation.error ? <p className="text-sm text-red-600">{String(mutation.error)}</p> : null}
      </div>
    </Modal>
  </>
  )
}
