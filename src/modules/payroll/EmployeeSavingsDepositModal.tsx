import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { getErrorMessage } from '../../lib/utils'

interface Props {
  employeeId: string
  employeeName: string
  onClose: () => void
}

export default function EmployeeSavingsDepositModal({ employeeId, employeeName, onClose }: Props) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')

  const mutation = useMutation({
    mutationFn: async () => {
      const n = parseFloat(amount)
      if (!Number.isFinite(n) || n <= 0) throw new Error('Enter a positive amount in USD.')
      const { error } = await supabase.rpc('employee_savings_manual_deposit', {
        p_employee_id: employeeId,
        p_amount_usd: n,
        p_note: note.trim() || '',
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.payables.all() })
      queryClient.invalidateQueries({ queryKey: ['employee_savings_overview'] })
      toast.success('Savings balance updated.')
      onClose()
    },
  })

  return (
    <Modal
      title={`Deposit to savings — ${employeeName}`}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Record deposit'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-muted-foreground">
          Increases this employee&apos;s internal savings liability (USD). Does not move cashbook until you pay them
          out via <strong>Withdraw</strong> (record payment on the same savings payable).
        </p>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Amount (USD)</label>
          <Input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Note (optional)</label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Voluntary deduction, bonus hold…" />
        </div>
        {mutation.error && (
          <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{getErrorMessage(mutation.error)}</p>
        )}
      </div>
    </Modal>
  )
}
