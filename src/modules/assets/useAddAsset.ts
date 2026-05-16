import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { Currency } from '../../types'

export interface AssetInput {
  name: string
  category?: string
  purchase_date?: string
  purchase_value: number
  current_value: number
  currency: Currency
  depreciation_rate?: number
  notes?: string
}

export function useAddAsset() {
  return useMutation({
    mutationFn: async (input: AssetInput) => {
      const { data, error } = await supabase
        .from('assets')
        .insert({ ...input, is_active: true,
          category: input.category ?? null, purchase_date: input.purchase_date ?? null,
          depreciation_rate: input.depreciation_rate ?? 0, notes: input.notes ?? null,
        })
        .select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all() })
      toast.success('Asset added.')
    },
  })
}
