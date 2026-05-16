import { useState } from 'react'
import Modal from '../../components/ui/Modal'
import { useSSPExchange } from './useSSPExchange'
import { useAuth } from '../../hooks/useAuth'
import { useCustodyBalance } from './useCustodyBalance'
import { useForexStore } from '../../store/useForexStore'
import { formatSSP, formatUSD, todayISO } from '../../lib/utils'

interface Props { onClose: () => void }

export default function SSPExchangeModal({ onClose }: Props) {
  const { user }   = useAuth()
  const mutation   = useSSPExchange()
  const forexRate  = useForexStore((s) => s.forexRate)
  const { ssp: sspBalance } = useCustodyBalance(user?.id)

  const [sspAmount,    setSSPAmount]    = useState('')
  const [rate,         setRate]         = useState(forexRate ? String(forexRate) : '')
  const [usdReceived,  setUSDReceived]  = useState('')
  const [bureau,       setBureau]       = useState('')
  const [notes,        setNotes]        = useState('')
  const [date,         setDate]         = useState(todayISO())
  const [error,        setError]        = useState<string | null>(null)

  const ssp = parseFloat(sspAmount) || 0
  const r   = parseFloat(rate) || 0
  const usd = parseFloat(usdReceived) || 0

  // Auto-calc USD when SSP amount or rate changes
  function handleSSPChange(v: string) {
    setSSPAmount(v)
    const s = parseFloat(v) || 0
    if (r > 0 && s > 0 && !usdReceived) {
      setUSDReceived((s / r).toFixed(2))
    }
  }

  function handleRateChange(v: string) {
    setRate(v)
    const newRate = parseFloat(v) || 0
    if (newRate > 0 && ssp > 0) {
      setUSDReceived((ssp / newRate).toFixed(2))
    }
  }

  const profitLoss = forexRate && forexRate > 0 ? usd - (ssp / forexRate) : null

  async function handleSubmit() {
    setError(null)
    if (ssp <= 0)    { setError('SSP amount must be greater than 0'); return }
    if (r <= 0)      { setError('Exchange rate must be greater than 0'); return }
    if (usd <= 0)    { setError('USD received must be greater than 0'); return }
    if (ssp > sspBalance) { setError(`Insufficient SSP balance (have ${formatSSP(sspBalance)})`); return }

    try {
      await mutation.mutateAsync({
        ssp_amount:    ssp,
        exchange_rate: r,
        usd_received:  usd,
        daily_rate:    forexRate ?? null,
        forex_bureau:  bureau.trim() || null,
        notes:         notes.trim() || null,
        date,
        profile_id:    user!.id,
      })
      onClose()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : (e as { message?: string })?.message ?? 'Exchange failed')
    }
  }

  return (
    <Modal
      title="SSP Exchange"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={mutation.isPending}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {mutation.isPending ? 'Processing…' : 'Record Exchange'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 p-3 text-sm">
          <span className="text-gray-500">SSP balance available: </span>
          <span className="font-mono font-medium">{formatSSP(sspBalance)}</span>
          {forexRate && (
            <span className="ml-3 text-gray-400">Day rate: {forexRate.toLocaleString()}</span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">SSP Amount to Exchange</label>
            <input
              type="number" min="0" step="0.01"
              value={sspAmount}
              onChange={(e) => handleSSPChange(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder="0.00"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Exchange Rate Used</label>
            <input
              type="number" min="0" step="0.01"
              value={rate}
              onChange={(e) => handleRateChange(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder="Rate from bureau"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">USD Received</label>
          <input
            type="number" min="0" step="0.01"
            value={usdReceived}
            onChange={(e) => setUSDReceived(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            placeholder="Auto-calculated — override if needed"
          />
          {ssp > 0 && r > 0 && (
            <p className="mt-1 text-xs text-gray-400">
              At this rate: {formatUSD(ssp / r)}
            </p>
          )}
        </div>

        {profitLoss !== null && usd > 0 && ssp > 0 && (
          <div className={`rounded-lg p-3 text-sm ${profitLoss >= 0 ? 'bg-green-50 border border-green-200 text-green-800' : 'bg-red-50 border border-red-200 text-red-800'}`}>
            vs. day rate: {profitLoss >= 0 ? '+' : ''}{formatUSD(profitLoss)}
            {profitLoss >= 0 ? ' — better than day rate' : ' — worse than day rate'}
          </div>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Forex Bureau (optional)</label>
            <input
              type="text"
              value={bureau}
              onChange={(e) => setBureau(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              placeholder="Bureau name"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes (optional)</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </Modal>
  )
}
