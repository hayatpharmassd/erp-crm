import { useState, useMemo } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useEmployees } from './useEmployees'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { computeAndInsertCashbookEntry } from '../cashbook/useAddCashbookEntry'
import { useAuth } from '../../hooks/useAuth'
import { cashLedgerForAccount } from './accountLedger'
import { formatCurrency, getErrorMessage, todayISO } from '../../lib/utils'
import type { Employee } from './useEmployees'

const selectCls =
  'w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

interface Props {
  onClose: () => void
  initialEmployee?: Pick<Employee, 'id' | 'full_name' | 'currency'> | null
}

export default function RecordSalaryAdvanceModal({ onClose, initialEmployee }: Props) {
  const { user, effectiveRole } = useAuth()
  const { data: accounts = [] } = useAccounts()
  const { data: empResult } = useEmployees({ page: 0, pageSize: 500 })
  const employees = useMemo(
    () => (empResult?.data ?? []).filter((e) => e.is_active),
    [empResult?.data],
  )

  const [employeeId, setEmployeeId] = useState(initialEmployee?.id ?? '')
  const [sourceAccountId, setSourceAccountId] = useState('')
  const [amount, setAmount] = useState('')
  const [advanceDate, setAdvanceDate] = useState(todayISO())
  const [note, setNote] = useState('')

  const selectedEmployee = employees.find((e) => e.id === employeeId) ?? initialEmployee ?? null
  const payCurrency = selectedEmployee?.currency ?? 'USD'

  const sourceAccounts = useMemo(
    () => accounts.filter((a) => a.currency === payCurrency),
    [accounts, payCurrency],
  )

  const selectedAccount = sourceAccounts.find((a) => a.id === sourceAccountId)
  const parsedAmount = parseFloat(amount) || 0

  const mutation = useMutation({
    mutationFn: async () => {
      if (!employeeId) throw new Error('Select an employee.')
      if (!sourceAccountId) throw new Error('Select the account to pay from.')
      if (!parsedAmount || parsedAmount <= 0) throw new Error('Enter a positive amount.')
      if (selectedAccount && selectedAccount.balance < parsedAmount) {
        throw new Error(
          `Insufficient balance on ${selectedAccount.name} (${formatCurrency(selectedAccount.balance, payCurrency)} available).`,
        )
      }

      const { data: advanceId, error } = await supabase.rpc('record_salary_advance', {
        p_employee_id: employeeId,
        p_source_account_id: sourceAccountId,
        p_amount: parsedAmount,
        p_advance_date: advanceDate,
        p_note: note.trim() || '',
      })
      if (error) throw error

      const ledger =
        selectedAccount &&
        (effectiveRole === 'accounting_assistant' || effectiveRole === 'admin')
          ? cashLedgerForAccount(selectedAccount)
          : null

      if (ledger && user?.id) {
        try {
          await computeAndInsertCashbookEntry({
            ledger_type: ledger,
            date: advanceDate,
            description: `Salary advance: ${selectedEmployee?.full_name ?? 'employee'}${note.trim() ? ` — ${note.trim()}` : ''}`,
            amount_in: 0,
            amount_out: parsedAmount,
            source: 'salary_advance',
            source_id: advanceId as string,
            created_by: user.id,
          })
        } catch {
          /* account balance already updated; cashbook is best-effort */
        }
      }

      return advanceId
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.salaryAdvances.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_ssp') })
      toast.success('Salary advance recorded.')
      onClose()
    },
  })

  return (
    <Modal
      title="Salary advance"
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Record advance'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-muted-foreground rounded-md border border-border bg-muted/30 px-3 py-2">
          Pays the employee early from the selected account (account balance is reduced immediately).
          The amount is recovered as a payroll deduction on the next run(s).
        </p>

        <div className="space-y-1.5">
          <Label>Employee</Label>
          <select
            value={employeeId}
            onChange={(e) => {
              setEmployeeId(e.target.value)
              setSourceAccountId('')
            }}
            className={selectCls}
            disabled={!!initialEmployee}
          >
            <option value="">Select employee…</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.full_name} ({e.currency})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <Label>Pay from account</Label>
          <select
            value={sourceAccountId}
            onChange={(e) => setSourceAccountId(e.target.value)}
            className={selectCls}
            disabled={!employeeId}
          >
            <option value="">Select account…</option>
            {sourceAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} — {formatCurrency(a.balance, a.currency)}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label>Amount ({payCurrency})</Label>
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={!sourceAccountId}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Date</Label>
            <Input type="date" value={advanceDate} onChange={(e) => setAdvanceDate(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Note (optional)</Label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason or reference" />
        </div>

        {mutation.error && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {getErrorMessage(mutation.error)}
          </p>
        )}
      </div>
    </Modal>
  )
}
