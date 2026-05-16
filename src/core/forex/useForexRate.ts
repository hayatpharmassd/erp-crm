import { useEffect, useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useForexStore } from '../../store/useForexStore'
import { todayISO } from '../../lib/utils'
import type { ForexRate } from '../../types'

export function useForexRate() {
  const setForexRate = useForexStore((s) => s.setForexRate)
  const instanceId   = useId()

  const query = useQuery({
    queryKey: queryKeys.forex.today(),
    queryFn: async (): Promise<ForexRate | null> => {
      const { data } = await supabase
        .from('forex_rates')
        .select('*')
        .eq('effective_date', todayISO())
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      return data ?? null
    },
  })

  useEffect(() => {
    setForexRate(query.data?.rate ?? null)
  }, [query.data?.rate, setForexRate])

  useEffect(() => {
    const channel = supabase
      .channel('forex_rates_' + instanceId)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'forex_rates' }, () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.forex.today() })
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [instanceId])

  return query
}
