import { useState } from 'react'
import Modal from '../../components/ui/Modal'
import { useAddAsset } from './useAddAsset'
import { useUpdateAsset } from './useUpdateAsset'
import type { Currency } from '../../types'
import type { Asset } from './useAssets'

interface Props {
  onClose: () => void
  initialData?: Asset
}

export default function NewAssetModal({ onClose, initialData }: Props) {
  const addMutation    = useAddAsset()
  const updateMutation = useUpdateAsset()
  const isEdit = !!initialData

  const [name, setName]           = useState(initialData?.name ?? '')
  const [category, setCategory]   = useState(initialData?.category ?? '')
  const [purchDate, setPurchDate] = useState(initialData?.purchase_date ?? '')
  const [purchVal, setPurchVal]   = useState(initialData ? String(initialData.purchase_value) : '')
  const [currVal, setCurrVal]     = useState(initialData ? String(initialData.current_value) : '')
  const [currency, setCurrency]   = useState<Currency>((initialData?.currency as Currency) ?? 'USD')
  const [deprRate, setDeprRate]   = useState(initialData ? String(Number(initialData.depreciation_rate) * 100) : '')
  const [notes, setNotes]         = useState(initialData?.notes ?? '')

  const isPending = isEdit ? updateMutation.isPending : addMutation.isPending
  const error = isEdit ? updateMutation.error : addMutation.error

  const submit = () => {
    if (!name.trim()) return
    const pv = parseFloat(purchVal) || 0
    const payload = {
      name, category: category || undefined, purchase_date: purchDate || undefined,
      purchase_value: pv, current_value: parseFloat(currVal) || pv,
      currency, depreciation_rate: parseFloat(deprRate) / 100 || 0, notes: notes || undefined,
    }
    if (isEdit) {
      updateMutation.mutate({ id: initialData!.id, ...payload }, { onSuccess: onClose })
    } else {
      addMutation.mutate(payload, { onSuccess: onClose })
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Asset' : 'New Asset'} onClose={onClose}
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
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Asset Name</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Delivery Vehicle"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
            <input type="text" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Vehicle"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Purchase Date</label>
            <input type="date" value={purchDate} onChange={(e) => setPurchDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
            <option value="USD">USD</option>
            <option value="SSP">SSP</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Purchase Value</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={purchVal} onChange={(e) => setPurchVal(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Current Book Value</label>
            <input type="number" step="0.01" min="0" placeholder="Same as purchase" value={currVal} onChange={(e) => setCurrVal(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Annual Depreciation Rate (%)</label>
          <input type="number" step="0.1" min="0" max="100" placeholder="e.g. 20" value={deprRate} onChange={(e) => setDeprRate(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional…"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none" />
        </div>
        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(error)}</p>}
      </div>
    </Modal>
  )
}
