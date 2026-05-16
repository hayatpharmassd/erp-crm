import { useMemo, useState } from 'react'
import Modal from '../../components/ui/Modal'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useMarkExpensePaid } from './useMarkExpensePaid'
import { formatCurrency, formatDate } from '../../lib/utils'
import type { Expense } from './useExpenses'

interface Props {
  expense: Expense
  onClose: () => void
}

export default function MarkExpenseClaimPaidModal({ expense, onClose }: Props) {
  const { data: accounts = [] } = useAccounts()
  const markPaid = useMarkExpensePaid()

  const paymentAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.is_active && a.type === 'asset' && a.currency === expense.currency,
      ),
    [accounts, expense.currency],
  )

  const [paymentAccountId, setPaymentAccountId] = useState('')
  const [formError, setFormError] = useState('')

  function submit() {
    setFormError('')
    if (!paymentAccountId) {
      setFormError('Select the account cash is paid from.')
      return
    }
    markPaid.mutate(
      { expense, paymentAccountId },
      { onSuccess: onClose },
    )
  }

  return (
    <Modal
      title="Pay expense claim"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={markPaid.isPending}>
            {markPaid.isPending ? 'Saving…' : 'Mark paid'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 space-y-1">
          <p><span className="text-muted-foreground">Date</span> · {formatDate(expense.date)}</p>
          <p className="font-medium">{expense.description}</p>
          <p className="font-mono tabular-nums">{formatCurrency(expense.amount, expense.currency)}</p>
        </div>
        <p className="text-xs text-muted-foreground">
          Records payment from the selected account, posts the expense to the GL, and writes the cashbook out line.
        </p>
        <div className="space-y-1.5">
          <Label>Pay from <span className="text-destructive">*</span></Label>
          <select
            value={paymentAccountId}
            onChange={(e) => setPaymentAccountId(e.target.value)}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="">— Select {expense.currency} asset account —</option>
            {paymentAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
          {paymentAccounts.length === 0 && (
            <p className="text-xs text-amber-600">No active {expense.currency} asset accounts found.</p>
          )}
        </div>
        {(formError || markPaid.error) && (
          <p className="text-sm text-destructive">{formError || String(markPaid.error)}</p>
        )}
      </div>
    </Modal>
  )
}
