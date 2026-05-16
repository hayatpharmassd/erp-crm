import { useState } from 'react'
import Modal from '../../components/ui/Modal'
import { useAddReceivable } from './useAddReceivable'
import { useUpdateReceivable } from './useUpdateReceivable'
import { useAccounts } from '../../core/accounts/useAccounts'
import { todayISO } from '../../lib/utils'
import type { Receivable } from './useReceivables'

interface Props {
  onClose: () => void
  initialData?: Receivable
}

export default function NewReceivableModal({ onClose, initialData }: Props) {
  const addMutation    = useAddReceivable()
  const updateMutation = useUpdateReceivable()
  const { data: accounts = [] } = useAccounts()
  const isEdit = !!initialData

  const [date, setDate]         = useState(initialData?.date ?? todayISO())
  const [customer, setCustomer] = useState(initialData?.customer_name ?? '')
  const [desc, setDesc]         = useState(initialData?.description ?? '')
  const [amtUSD, setAmtUSD]     = useState(initialData ? String(initialData.amount_usd) : '')
  const [amtSSP, setAmtSSP]     = useState(initialData ? String(initialData.amount_ssp) : '')
  const [dueDate, setDueDate]   = useState(initialData?.due_date ?? '')
  const [acctId, setAcctId]     = useState(initialData?.account_id ?? '')

  const mutation = isEdit ? updateMutation : addMutation
  const isPending = mutation.isPending
  const error = mutation.error

  const submit = () => {
    if (!customer.trim()) return
    const payload = {
      date, customer_name: customer, description: desc || undefined,
      amount_usd: parseFloat(amtUSD) || 0, amount_ssp: parseFloat(amtSSP) || 0,
      due_date: dueDate || undefined, account_id: acctId || undefined,
    }
    if (isEdit) {
      updateMutation.mutate({ id: initialData!.id, ...payload }, { onSuccess: onClose })
    } else {
      addMutation.mutate(payload, { onSuccess: onClose })
    }
  }

  return (
    <Modal
      title={isEdit ? 'Edit Receivable' : 'New Receivable'}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          <button onClick={submit} disabled={isPending} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
            {isPending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Due Date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Customer Name</label>
          <input type="text" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Customer"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
          <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Amount (USD)</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={amtUSD} onChange={(e) => setAmtUSD(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Amount (SSP)</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={amtSSP} onChange={(e) => setAmtSSP(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Account</label>
          <select value={acctId} onChange={(e) => setAcctId(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
            <option value="">None</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(error)}</p>}
      </div>
    </Modal>
  )
}
