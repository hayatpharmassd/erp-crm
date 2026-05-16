import { useMemo, useState } from 'react'
import Modal from '../../components/ui/Modal'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useApproveExpenseClaim } from './useApproveExpenseClaim'
import { formatCurrency, formatDate } from '../../lib/utils'
import type { Expense } from './useExpenses'

interface Props {
  expense: Expense
  onClose: () => void
}

export default function ApproveExpenseClaimModal({ expense, onClose }: Props) {
  const { data: accounts = [] } = useAccounts()
  const approve = useApproveExpenseClaim()

  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.is_active && a.type === 'expense'),
    [accounts],
  )

  const [debitAccountId, setDebitAccountId] = useState('')
  const [formError, setFormError] = useState('')

  function submit() {
    setFormError('')
    if (!debitAccountId) {
      setFormError('Select the expense GL account for this claim.')
      return
    }
    approve.mutate(
      { expenseId: expense.id, debitAccountId },
      { onSuccess: onClose },
    )
  }

  return (
    <Modal
      title="Approve expense claim"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={approve.isPending}>
            {approve.isPending ? 'Approving…' : 'Approve claim'}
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
          Assign the expense GL account. The accounting assistant will choose which cash or bank account pays this when marking it paid.
        </p>
        <div className="space-y-1.5">
          <Label>Expense GL account <span className="text-destructive">*</span></Label>
          <select
            value={debitAccountId}
            onChange={(e) => setDebitAccountId(e.target.value)}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="">— Select expense account —</option>
            {expenseAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
            ))}
          </select>
        </div>
        {(formError || approve.error) && (
          <p className="text-sm text-destructive">{formError || String(approve.error)}</p>
        )}
      </div>
    </Modal>
  )
}
