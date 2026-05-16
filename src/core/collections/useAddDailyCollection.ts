import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { invalidateCollectionQueries } from './invalidateCollectionQueries'
import { useAuth } from '../../hooks/useAuth'
import { useForexStore } from '../../store/useForexStore'
import { computeAndInsertCashbookEntry } from '../../modules/cashbook/useAddCashbookEntry'
import { roleReceivesCustodyCash } from './custodyFromCollection'
import type { DailyCollectionStatus } from '../../types'

export interface DailyCollectionInput {
  date: string
  net_sales_usd: number
  submitted_usd: number
  submitted_ssp: number
  notes?: string
}

export function useAddDailyCollection() {
  const { user, profile } = useAuth()
  const forexRate = useForexStore((s) => s.forexRate)

  return useMutation({
    mutationFn: async (input: DailyCollectionInput) => {
      const rate = forexRate ?? 1
      const ssp_equivalent = (input.net_sales_usd - input.submitted_usd) * rate
      const total_usd_equivalent = input.submitted_usd + (input.submitted_ssp / rate)
      const isBalanced = Math.abs(total_usd_equivalent - input.net_sales_usd) < 0.01
      const status: DailyCollectionStatus = isBalanced ? 'pending' : 'discrepancy'

      const { data, error } = await supabase
        .from('daily_collections')
        .insert({
          date: input.date,
          net_sales_usd: input.net_sales_usd,
          submitted_usd: input.submitted_usd,
          submitted_ssp: input.submitted_ssp,
          ssp_equivalent,
          rate_used: rate,
          status,
          notes: input.notes ?? null,
          submitted_by: user?.id ?? null,
        })
        .select()
        .single()
      if (error) throw error

      const hasCash = input.submitted_usd > 0 || input.submitted_ssp > 0
      // WM/admin: custody + cashbook via RPC. Other roles: legacy cashbook-only path (no custody).
      if (hasCash && roleReceivesCustodyCash(profile?.app_role) && user?.id) {
        const { error: rpcErr } = await supabase.rpc('receive_cash_from_erp', {
          p_profile_id: user.id,
          p_amount_usd: input.submitted_usd,
          p_amount_ssp: input.submitted_ssp,
          p_collection_date: input.date,
          p_forex_rate: rate,
          p_skip_cashbook: false,
        })
        if (rpcErr) throw rpcErr
      } else if (hasCash) {
        const desc = `Daily collection ${input.date}`
        try {
          if (input.submitted_usd > 0) {
            await computeAndInsertCashbookEntry({
              ledger_type: 'cash_usd',
              date: input.date,
              description: desc,
              amount_in: input.submitted_usd,
              amount_out: 0,
              source: 'collection',
              source_id: data.id,
              created_by: user?.id ?? null,
            })
          }
          if (input.submitted_ssp > 0) {
            await computeAndInsertCashbookEntry({
              ledger_type: 'cash_ssp',
              date: input.date,
              description: desc,
              amount_in: input.submitted_ssp,
              amount_out: 0,
              forex_rate_used: forexRate ?? null,
              source: 'collection',
              source_id: data.id,
              created_by: user?.id ?? null,
            })
          }
        } catch {
          /* best-effort */
        }
      }

      return data
    },
    onSuccess: () => {
      invalidateCollectionQueries()
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
      }
      toast.success('Daily collection saved.')
    },
  })
}
