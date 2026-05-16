import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'
import { useForexStore } from '../../store/useForexStore'
import { useSettingsStore } from '../../store/useSettingsStore'
import { computeAndInsertCashbookEntry } from '../cashbook/useAddCashbookEntry'
import type { Currency } from '../../types'

export interface ExpenseInput {
  date: string
  description: string
  amount: number
  currency: Currency
  category?: string
  /** Cash / bank account credited in journal (same as today). */
  account_id?: string
  /** Expense GL account (Fuel, etc.); optional, falls back to system bucket. */
  debit_account_id?: string
  receiptFile?: File | null
  /** Staff claim → always pending_approval; GL + cash when AA marks paid. */
  entry_kind?: 'direct' | 'claim'
}

export function useAddExpense() {
  const { user } = useAuth()
  const forexRate = useForexStore((s) => s.forexRate)
  const threshold = useSettingsStore((s) => s.expenseApprovalThreshold)

  return useMutation({
    mutationFn: async (input: ExpenseInput) => {
      let receipt_url: string | null = null
      if (input.receiptFile) {
        const ext = input.receiptFile.name.split('.').pop()
        const path = `${user?.id ?? 'anon'}/${Date.now()}.${ext}`
        const { error: uploadErr } = await supabase.storage
          .from('expense-receipts')
          .upload(path, input.receiptFile, { contentType: input.receiptFile.type })
        if (uploadErr) throw uploadErr
        receipt_url = path
      }

      const entryKind = input.entry_kind ?? 'direct'
      const amountUSD =
        input.currency === 'USD' ? input.amount : forexRate ? input.amount / forexRate : input.amount

      let status: 'pending_approval' | 'approved' | 'pending'
      if (entryKind === 'claim') {
        status = 'pending_approval'
      } else if (threshold > 0 && amountUSD >= threshold) {
        status = 'pending_approval'
      } else {
        status = 'approved'
      }

      const { data, error } = await supabase
        .from('expenses')
        .insert({
          date: input.date,
          description: input.description,
          amount: input.amount,
          currency: input.currency,
          category: input.category ?? null,
          account_id: entryKind === 'claim' ? null : (input.account_id ?? null),
          debit_account_id: entryKind === 'claim' ? null : (input.debit_account_id ?? null),
          receipt_url,
          submitted_by: user?.id ?? null,
          status,
          entry_kind: entryKind,
        })
        .select()
        .single()
      if (error) throw error

      // Cash movement only when cash leaves immediately (direct + already approved)
      if (entryKind === 'direct' && status === 'approved') {
        try {
          const ledgerType = input.currency === 'USD' ? 'cash_usd' : 'cash_ssp'
          await computeAndInsertCashbookEntry({
            ledger_type: ledgerType,
            date: input.date,
            description: `Expense: ${input.description}`,
            amount_in: 0,
            amount_out: input.amount,
            forex_rate_used: input.currency === 'SSP' ? (forexRate ?? null) : null,
            source: 'expense',
            source_id: data.id,
            created_by: user?.id ?? null,
          })
        } catch {
          /* best-effort */
        }
      }

      return data
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      if (user?.id && data.entry_kind === 'direct' && data.status === 'approved') {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      }
      if (data.status === 'pending_approval') {
        toast.success(data.entry_kind === 'claim' ? 'Expense claim submitted for review.' : 'Expense submitted for approval.')
      } else {
        toast.success('Expense recorded.')
      }
    },
  })
}
