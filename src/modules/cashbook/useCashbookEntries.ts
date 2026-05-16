import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { CashbookEntry } from '../../types'

export type LedgerType = 'cash_usd' | 'cash_ssp' | 'due_usd' | 'due_ssp'

export interface CashbookParams {
  ledgerType: LedgerType
  page?: number
  pageSize?: number
  search?: string
}

export function useCashbookEntries({ ledgerType, page = 0, pageSize = 25, search = '' }: CashbookParams) {
  const qc = useQueryClient()

  useEffect(() => {
    const channel = supabase
      .channel(`cashbook_rt_${ledgerType}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cashbook_entries', filter: `ledger_type=eq.${ledgerType}` },
        () => { qc.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger(ledgerType) }) },
      )
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [ledgerType, qc])

  return useQuery({
    queryKey: [...queryKeys.cashbook.byLedger(ledgerType), page, pageSize, search],
    queryFn: async (): Promise<{ data: CashbookEntry[]; total: number }> => {
      let q = supabase
        .from('cashbook_entries')
        .select('*', { count: 'exact' })
        .eq('ledger_type', ledgerType)
        .is('deleted_at', null)
      if (search) q = q.ilike('description', `%${search}%`)
      const from = page * pageSize
      const to = from + pageSize - 1
      const { data, error, count } = await q
        .order('date', { ascending: true })
        .order('created_at', { ascending: true })
        .range(from, to)
      if (error) throw error
      return { data: data ?? [], total: count ?? 0 }
    },
  })
}
