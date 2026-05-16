import { useState } from 'react'
import Modal from '../../components/ui/Modal'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { formatUSD, formatSSP, formatDate } from '../../lib/utils'
import type { CashbookEntry } from '../../types'

interface Props {
  entry: CashbookEntry
  onClose: () => void
}

export default function CorrectionModal({ entry, onClose }: Props) {
  const [amountIn,     setAmountIn]     = useState(String(entry.amount_in))
  const [amountOut,    setAmountOut]    = useState(String(entry.amount_out))
  const [description,  setDescription]  = useState(entry.description)
  const [reason,       setReason]       = useState('')
  const [error,        setError]        = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc('perform_correction', {
        p_original_id:           entry.id,
        p_corrected_amount_in:   parseFloat(amountIn) || 0,
        p_corrected_amount_out:  parseFloat(amountOut) || 0,
        p_corrected_description: description,
        p_correction_reason:     reason.trim(),
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger(entry.ledger_type as 'cash_usd' | 'cash_ssp' | 'due_usd' | 'due_ssp') })
      toast.success('Correction saved.')
      onClose()
    },
  })

  const isCurrencySSP = entry.ledger_type === 'cash_ssp' || entry.ledger_type === 'due_ssp'
  const fmt = (n: number) => isCurrencySSP ? formatSSP(n) : formatUSD(n)

  async function handleSave() {
    setError(null)
    if (!reason.trim()) { setError('Correction reason is required'); return }
    try {
      await mutation.mutateAsync()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Correction failed')
    }
  }

  return (
    <Modal
      title="Correct Cashbook Entry"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={mutation.isPending}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {mutation.isPending ? 'Saving…' : 'Save Correction'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 p-3 text-sm space-y-1">
          <p className="font-medium text-gray-700 mb-2">Original Entry (read-only)</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-gray-600">
            <span>Date:</span>
            <span>{formatDate(entry.date)}</span>
            <span>Ledger:</span>
            <span className="capitalize">{entry.ledger_type.replace('_', ' ')}</span>
            <span>Description:</span>
            <span className="truncate">{entry.description}</span>
            <span>In:</span>
            <span className="font-mono">{fmt(entry.amount_in)}</span>
            <span>Out:</span>
            <span className="font-mono">{fmt(entry.amount_out)}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Corrected Amount In</label>
            <input
              type="number" min="0" step="0.01"
              value={amountIn}
              onChange={(e) => setAmountIn(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Corrected Amount Out</label>
            <input
              type="number" min="0" step="0.01"
              value={amountOut}
              onChange={(e) => setAmountOut(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Reason for Correction <span className="text-red-500">*</span>
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            placeholder="Required — explain why this correction is needed"
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Modal>
  )
}
