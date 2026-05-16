import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { todayISO } from '../../lib/utils'

export function useSetForexRate() {
  return useMutation({
    mutationFn: async (rate: number) => {
      const { data: { session } } = await supabase.auth.getSession()
      const setBy = session?.user?.id ?? null
      const { data, error } = await supabase
        .from('forex_rates')
        .upsert(
          { rate, effective_date: todayISO(), set_by: setBy },
          { onConflict: 'effective_date' },
        )
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.forex.today() })
      queryClient.invalidateQueries({ queryKey: queryKeys.forex.all() })
      toast.success('Forex rate saved for today.')
    },
  })
}
