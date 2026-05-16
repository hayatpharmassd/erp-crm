import { useState } from 'react'
import Modal from '../../components/ui/Modal'
import Badge from '../../components/ui/Badge'
import { useAddDailyCollection } from './useAddDailyCollection'
import { useEditDailyCollection } from './useEditDailyCollection'
import { useForexStore } from '../../store/useForexStore'
import { formatSSP, formatUSD, todayISO } from '../../lib/utils'
import type { DailyCollection } from '../../types'

interface Props {
  onClose: () => void
  initialData?: DailyCollection
}

export default function NewDailyCollectionModal({ onClose, initialData }: Props) {
  const addMutation  = useAddDailyCollection()
  const editMutation = useEditDailyCollection(initialData!)
  const isEdit       = !!initialData
  const forexRate    = useForexStore((s) => s.forexRate)

  const [date, setDate]         = useState(initialData?.date ?? todayISO())
  const [netSales, setNetSales] = useState(String(initialData?.net_sales_usd ?? ''))
  const [subUSD, setSubUSD]     = useState(String(initialData?.submitted_usd ?? ''))
  const [subSSP, setSubSSP]     = useState(String(initialData?.submitted_ssp ?? ''))
  const [notes, setNotes]       = useState(initialData?.notes ?? '')
  const [error, setError]       = useState<string | null>(null)

  const rate        = isEdit ? (initialData?.rate_used ?? forexRate ?? 1) : (forexRate ?? 1)
  const ns          = parseFloat(netSales) || 0
  const su          = parseFloat(subUSD)   || 0
  const ss          = parseFloat(subSSP)   || 0
  const sspEquiv    = (ns - su) * rate
  const totalInUSD  = su + ss / rate
  const balanced    = Math.abs(totalInUSD - ns) < 0.01
  const hasValues   = ns > 0

  const isPending = isEdit ? editMutation.isPending : addMutation.isPending

  const submit = async () => {
    if (!date || ns <= 0) { setError('Date and Net Sales are required.'); return }
    if (!isEdit && !forexRate) { setError('No forex rate set for today.'); return }
    setError(null)

    if (isEdit && initialData) {
      editMutation.mutate(
        {
          id: initialData.id,
          date,
          net_sales_usd:  ns,
          submitted_usd:  su,
          submitted_ssp:  ss,
          rate_used:      rate,
          ssp_equivalent: sspEquiv,
          notes:          notes || null,
        },
        { onSuccess: onClose },
      )
    } else {
      addMutation.mutate(
        { date, net_sales_usd: ns, submitted_usd: su, submitted_ssp: ss, notes: notes || undefined },
        { onSuccess: onClose },
      )
    }
  }

  return (
    <Modal
      title={isEdit ? 'Edit Daily Collection' : 'New Daily Collection'}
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
        {!forexRate && !isEdit && <p className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700">No rate set for today — SSP calculations will use 1:1.</p>}
        {isEdit && <p className="rounded bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-700">Editing this record will create an audit log entry.</p>}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Net Sales (USD)</label>
          <input type="number" step="0.01" min="0" placeholder="0.00" value={netSales} onChange={(e) => setNetSales(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Submitted USD</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={subUSD} onChange={(e) => setSubUSD(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Submitted SSP</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={subSSP} onChange={(e) => setSubSSP(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>

        {hasValues && (
          <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-gray-500">SSP Equivalent</span>
              <span className="font-medium">{formatSSP(sspEquiv)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Rate Used</span>
              <span className="font-medium">{rate.toLocaleString()} SSP/USD</span>
            </div>
            <div className="flex justify-between items-center border-t border-gray-200 pt-1.5">
              <span className="text-gray-500">Total Collected (USD equiv.)</span>
              <span className="font-medium">{formatUSD(totalInUSD)}</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-500">Expected</span>
              <span className="font-medium">{formatUSD(ns)}</span>
            </div>
            <div className="flex justify-end pt-1">
              <Badge label={balanced ? 'Balanced' : 'Discrepancy'} variant={balanced ? 'green' : 'red'} />
            </div>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional…"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500 resize-none" />
        </div>

        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
        {addMutation.error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(addMutation.error)}</p>}
        {editMutation.error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(editMutation.error)}</p>}
      </div>
    </Modal>
  )
}
