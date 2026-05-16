import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Modal from '../../components/ui/Modal'
import { useAccounts } from './useAccounts'
import { useForexStore } from '../../store/useForexStore'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { withAudit } from '../../lib/audit'
import { computeAndInsertCashbookEntry } from '../../modules/cashbook/useAddCashbookEntry'
import { todayISO, clientRandomUUID } from '../../lib/utils'
import type { Account } from '../../types'

const selectCls = 'w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

interface Props { onClose: () => void }

export default function TransferModal({ onClose }: Props) {
  const { data: accounts = [] } = useAccounts()
  const forexRate = useForexStore((s) => s.forexRate)
  const { user } = useAuth()

  const [fromId, setFromId] = useState('')
  const [toId, setToId]     = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote]     = useState('')
  const [error, setError]   = useState<string | null>(null)

  const fromAcc = accounts.find((a) => a.id === fromId)
  const toAcc   = accounts.find((a) => a.id === toId)
  const isCross = fromAcc && toAcc && fromAcc.currency !== toAcc.currency

  const ledgerFor = (currency: string) => currency === 'USD' ? 'cash_usd' : 'cash_ssp'

  const transfer = useMutation({
    mutationFn: async () => {
      const amt = parseFloat(amount)
      const pendingId = clientRandomUUID()
      return withAudit(
        {
          action: 'INSERT',
          module: 'FIN',
          tableName: 'transfers',
          recordId: pendingId,
          resourceLabel: `Transfer ${fromAcc?.name ?? '?'} → ${toAcc?.name ?? '?'}`,
          loadBefore: async () => ({
            from_account_id: fromId,
            from_account_name: fromAcc?.name,
            from_balance: fromAcc?.balance,
            to_account_id: toId,
            to_account_name: toAcc?.name,
            to_balance: toAcc?.balance,
            amount: amt,
            currency: fromAcc?.currency,
            cross_currency: isCross,
            rate: forexRate ?? 1,
            note: note || null,
          }),
        },
        async () => {
          const { data: id, error: rpcErr } = await supabase.rpc('transfer_funds', {
            from_id:  fromId,
            to_id:    toId,
            amount:   amt,
            currency: fromAcc?.currency ?? 'USD',
            rate:     forexRate ?? 1,
          })
          if (rpcErr) throw rpcErr
          if (!id) throw new Error('Transfer did not complete.')

          const today = todayISO()
          const desc = note ? `Transfer: ${note}` : `Transfer to ${toAcc?.name ?? 'account'}`

          if (fromAcc) {
            try {
              await computeAndInsertCashbookEntry({
                ledger_type: ledgerFor(fromAcc.currency) as 'cash_usd' | 'cash_ssp' | 'due_usd' | 'due_ssp',
                date: today,
                description: desc,
                amount_in: 0,
                amount_out: amt,
                forex_rate_used: isCross ? (forexRate ?? null) : null,
                source: 'transfer',
                source_id: id,
                created_by: user?.id ?? null,
              })
            } catch { /* best-effort */ }
          }

          if (toAcc) {
            const toAmt = isCross && fromAcc?.currency === 'USD' && forexRate
              ? amt * forexRate
              : isCross && fromAcc?.currency === 'SSP' && forexRate
                ? amt / forexRate
                : amt
            try {
              await computeAndInsertCashbookEntry({
                ledger_type: ledgerFor(toAcc.currency) as 'cash_usd' | 'cash_ssp' | 'due_usd' | 'due_ssp',
                date: today,
                description: `Transfer from ${fromAcc?.name ?? 'account'}${note ? ': ' + note : ''}`,
                amount_in: toAmt,
                amount_out: 0,
                forex_rate_used: isCross ? (forexRate ?? null) : null,
                source: 'transfer',
                source_id: id,
                created_by: user?.id ?? null,
              })
            } catch { /* best-effort */ }
          }

          return { transfer_id: id, from: fromAcc, to: toAcc, amount: amt }
        },
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.transfers.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_ssp') })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      toast.success('Transfer completed.')
      onClose()
    },
  })

  const submit = () => {
    if (!fromId || !toId) { setError('Select both accounts.'); return }
    if (fromId === toId)  { setError('Source and destination must differ.'); return }
    if (!parseFloat(amount) || parseFloat(amount) <= 0) { setError('Enter a valid amount.'); return }
    setError(null)
    transfer.mutate()
  }

  const accountOption = (a: Account) => `${a.name} (${a.currency}) — ${a.currency === 'SSP' ? 'SSP ' : '$'}${Number(a.balance).toFixed(2)}`

  return (
    <Modal
      title="Transfer Funds"
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={submit} disabled={transfer.isPending}>
            {transfer.isPending ? 'Transferring…' : 'Transfer'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
        )}
        {transfer.isError && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {transfer.error instanceof Error ? transfer.error.message : 'Transfer failed.'}
          </p>
        )}

        <div className="space-y-1.5">
          <Label>From account</Label>
          <select value={fromId} onChange={(e) => setFromId(e.target.value)} className={selectCls}>
            <option value="">Select source…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{accountOption(a)}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label>To account</Label>
          <select value={toId} onChange={(e) => setToId(e.target.value)} className={selectCls}>
            <option value="">Select destination…</option>
            {accounts.filter((a) => a.id !== fromId).map((a) => (
              <option key={a.id} value={a.id}>{accountOption(a)}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label>Amount ({fromAcc?.currency ?? 'USD'})</Label>
          <Input type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>

        {isCross && forexRate && (
          <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/30 px-3 py-2">
            Cross-currency transfer at rate <strong>{forexRate}</strong>.
            {fromAcc?.currency === 'USD' && toAcc && (
              <> Recipient receives approximately <strong>{(parseFloat(amount) || 0) * forexRate}</strong> SSP.</>
            )}
            {fromAcc?.currency === 'SSP' && toAcc && (
              <> Recipient receives approximately <strong>{((parseFloat(amount) || 0) / forexRate).toFixed(2)}</strong> USD.</>
            )}
          </p>
        )}

        <div className="space-y-1.5">
          <Label>Note (optional)</Label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reference or memo" />
        </div>
      </div>
    </Modal>
  )
}
