import { useState } from 'react'
import Modal from '../../components/ui/Modal'
import { useUpdateReceivable } from './useUpdateReceivable'
import { todayISO, formatUSD } from '../../lib/utils'
import type { Receivable } from './useReceivables'

interface Props {
  row: Receivable
  onClose: () => void
}

export default function RecordPaymentModal({ row, onClose }: Props) {
  const mutation = useUpdateReceivable()
  const [date, setDate]     = useState(todayISO())
  const [amount, setAmount] = useState('')
  const [note, setNote]     = useState('')

  const outstanding = row.outstanding_usd
  const paid = parseFloat(amount) || 0

  const submit = () => {
    if (!paid || paid <= 0) return
    const newOutstanding = Math.max(0, outstanding - paid)
    const newStatus: Receivable['status'] = newOutstanding === 0 ? 'received' : 'partial'
    mutation.mutate(
      { id: row.id, outstanding_usd: newOutstanding, status: newStatus },
      { onSuccess: onClose }
    )
  }

  return (
    <Modal title="Record Payment" onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          <button onClick={submit} disabled={mutation.isPending || !paid} className="rounded-lg bg-green-600 px-4 py-2 text-sm text-white hover:bg-green-700 disabled:opacity-60">
            {mutation.isPending ? 'Saving…' : 'Record Payment'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-sm space-y-1">
          <div className="flex justify-between">
            <span className="text-gray-500">Customer</span>
            <span className="font-medium">{row.customer_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Outstanding (USD)</span>
            <span className="font-medium text-red-600">{formatUSD(outstanding)}</span>
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Payment Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Amount Received (USD)</label>
          <input type="number" step="0.01" min="0" max={outstanding} placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          {paid > 0 && (
            <p className="text-xs text-gray-500 mt-1">
              Remaining after payment: {formatUSD(Math.max(0, outstanding - paid))}
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Note (optional)</label>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Bank transfer, cash…"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        {mutation.error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(mutation.error)}</p>}
      </div>
    </Modal>
  )
}
