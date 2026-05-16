import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import type { Database } from '../../types/database'

type AssetUpdate = Database['public']['Tables']['assets']['Update']

export function useUpdateAsset() {
  return useMutation({
    mutationFn: async ({ id, ...update }: AssetUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('assets').update(update).eq('id', id).select().single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all() })
      toast.success('Asset updated.')
    },
  })
}
