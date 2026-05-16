import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'
import { computeAndInsertCashbookEntry } from '../cashbook/useAddCashbookEntry'

export interface PettyCashFloatRow {
  id: string
  issued_to: string | null
  issued_by: string | null
  amount: number
  currency: string
  purpose: string | null
  date_issued: string
  date_returned: string | null
  amount_returned: number
  amount_spent: number
  status: string
  notes: string | null
  created_at: string
  issued_to_profile?: { full_name: string } | null
  issued_by_profile?: { full_name: string } | null
}

export function usePettyCashFloats() {
  return useQuery({
    queryKey: queryKeys.pettyCash.all(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('petty_cash_floats')
        .select(`
          *,
          issued_to_profile:profiles!petty_cash_floats_issued_to_fkey(full_name),
          issued_by_profile:profiles!petty_cash_floats_issued_by_fkey(full_name)
        `)
        .order('date_issued', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as PettyCashFloatRow[]
    },
  })
}

export interface IssuePettyCashInput {
  issued_to: string
  amount: number
  currency: 'USD' | 'SSP'
  purpose?: string
  date_issued: string
}

export function useIssuePettyCash() {
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (input: IssuePettyCashInput) => {
      const { data, error } = await supabase
        .from('petty_cash_floats')
        .insert({
          issued_to: input.issued_to,
          issued_by: user?.id ?? null,
          amount: input.amount,
          currency: input.currency,
          purpose: input.purpose ?? null,
          date_issued: input.date_issued,
          status: 'open',
        })
        .select()
        .single()
      if (error) throw error

      // Write cashbook out
      try {
        await computeAndInsertCashbookEntry({
          ledger_type: input.currency === 'USD' ? 'cash_usd' : 'cash_ssp',
          date: input.date_issued,
          description: `Petty cash issued: ${input.purpose ?? 'Float'}`,
          amount_in: 0,
          amount_out: input.amount,
          source: 'petty_cash',
          source_id: data.id,
          created_by: user?.id ?? null,
        })
      } catch { /* best-effort */ }

      return data
    },
    onSuccess: (_, input) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.pettyCash.all() })
      if (user?.id && input.amount > 0) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      }
      toast.success('Petty cash float issued.')
    },
  })
}

export interface SettlePettyCashInput {
  id: string
  amount_returned: number
  amount_spent: number
  date_returned: string
  notes?: string
  currency: string
}

export function useSettlePettyCash() {
  const { user } = useAuth()
  return useMutation({
    mutationFn: async (input: SettlePettyCashInput) => {
      const status = input.amount_returned >= 0 ? 'settled' : 'outstanding'
      const { data, error } = await supabase
        .from('petty_cash_floats')
        .update({
          amount_returned: input.amount_returned,
          amount_spent: input.amount_spent,
          date_returned: input.date_returned,
          notes: input.notes ?? null,
          status,
        })
        .eq('id', input.id)
        .select()
        .single()
      if (error) throw error

      // Write cashbook in for returned amount
      if (input.amount_returned > 0) {
        try {
          await computeAndInsertCashbookEntry({
            ledger_type: input.currency === 'USD' ? 'cash_usd' : 'cash_ssp',
            date: input.date_returned,
            description: `Petty cash returned`,
            amount_in: input.amount_returned,
            amount_out: 0,
            source: 'petty_cash',
            source_id: input.id,
            created_by: user?.id ?? null,
          })
        } catch { /* best-effort */ }
      }

      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.pettyCash.all() })
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.allBalances() })
      }
      toast.success('Petty cash float settled.')
    },
  })
}
