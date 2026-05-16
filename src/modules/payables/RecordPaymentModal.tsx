import { useState } from 'react'
import { useUpdatePayable } from './useUpdatePayable'
import { useAuth } from '../../hooks/useAuth'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { computeAndInsertCashbookEntry } from '../cashbook/useAddCashbookEntry'
import Modal from '../../components/ui/Modal'
import { todayISO, formatUSD } from '../../lib/utils'
import type { Payable } from './usePayables'

interface Props {
  row: Payable
  onClose: () => void
}

/** AA / admin paying a vendor from physical till: cashbook OUT + DB trigger reduces custody. */
function shouldPostCashbookForCustody(role: string | null | undefined): boolean {
  return role === 'accounting_assistant' || role === 'admin'
}

export default function RecordPaymentModal({ row, onClose }: Props) {
  const mutation = useUpdatePayable()
  const { user, effectiveRole } = useAuth()
  const [date, setDate] = useState(todayISO())
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')

  const outstanding = row.outstanding_usd
  const paid = parseFloat(amount) || 0

  const submit = async () => {
    if (!paid || paid <= 0) return
    const newOutstanding = Math.max(0, outstanding - paid)
    const newStatus: Payable['status'] = newOutstanding === 0 ? 'paid' : 'partial'
    try {
      await mutation.mutateAsync({ id: row.id, outstanding_usd: newOutstanding, status: newStatus })
    } catch {
      return
    }

    if (shouldPostCashbookForCustody(effectiveRole) && user?.id) {
      try {
        await computeAndInsertCashbookEntry({
          ledger_type: 'cash_usd',
          date,
          description: `Payable: ${row.vendor_name}${note.trim() ? ` — ${note.trim()}` : ''}`,
          amount_in: 0,
          amount_out: paid,
          source: 'payable',
          source_id: row.id,
          created_by: user.id,
        })
      } catch {
        /* cashbook optional; payable already saved */
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
    }
    onClose()
  }

  return (
    <Modal title="Record Payment" onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          <button type="button" onClick={() => void submit()} disabled={mutation.isPending || !paid} className="rounded-lg bg-green-600 px-4 py-2 text-sm text-white hover:bg-green-700 disabled:opacity-60">
            {mutation.isPending ? 'Saving…' : 'Record Payment'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/30 px-3 py-2">
          For <strong>Accounting Assistant</strong> or <strong>Admin</strong>, this also posts a <strong>cash USD</strong> out
          line and reduces <strong>cash custody</strong> (physical till). Others only update the payable balance.
        </p>
        <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-sm space-y-1">
          <div className="flex justify-between">
            <span className="text-gray-500">Vendor</span>
            <span className="font-medium">{row.vendor_name}</span>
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
          <label className="block text-sm font-medium text-gray-700 mb-1">Amount Paid (USD)</label>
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
