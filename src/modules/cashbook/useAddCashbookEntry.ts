import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'
import type { LedgerType } from './useCashbookEntries'

export interface CashbookEntryInput {
  ledger_type: LedgerType
  date: string
  description: string
  amount_in: number
  amount_out: number
  forex_rate_used?: number | null
  source?: string
  source_id?: string | null
}

export async function computeAndInsertCashbookEntry(
  input: CashbookEntryInput & { created_by: string | null }
) {
  const { data: balance, error: rpcErr } = await supabase.rpc('get_next_ledger_balance', {
    p_ledger_type: input.ledger_type,
    p_date: input.date,
    p_amount_in: input.amount_in,
    p_amount_out: input.amount_out,
  })
  if (rpcErr) throw rpcErr

  const isSSP = input.ledger_type === 'cash_ssp' || input.ledger_type === 'due_ssp'
  const usd_equivalent =
    isSSP && input.forex_rate_used
      ? (input.amount_in > 0 ? input.amount_in : input.amount_out) / input.forex_rate_used
      : null

  const { data, error } = await supabase
    .from('cashbook_entries')
    .insert({
      ledger_type: input.ledger_type,
      date: input.date,
      description: input.description,
      amount_in: input.amount_in,
      amount_out: input.amount_out,
      balance: balance ?? 0,
      forex_rate_used: input.forex_rate_used ?? null,
      usd_equivalent,
      source: input.source ?? 'manual',
      source_id: input.source_id ?? null,
      created_by: input.created_by,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export function useAddCashbookEntry() {
  const { user } = useAuth()

  return useMutation({
    mutationFn: (input: CashbookEntryInput) =>
      computeAndInsertCashbookEntry({ ...input, created_by: user?.id ?? null }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger(vars.ledger_type) })
      if (
        user?.id &&
        vars.amount_out > 0 &&
        (vars.ledger_type === 'cash_usd' || vars.ledger_type === 'cash_ssp')
      ) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      }
      toast.success('Cashbook entry posted.')
    },
  })
}
