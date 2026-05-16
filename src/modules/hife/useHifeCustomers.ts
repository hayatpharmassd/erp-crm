import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { HifeCustomerListItem, HifeCustomerType } from './types'

const LIST_SELECT =
  'id, name, customer_type, territory_zone, city, crm_status, penetration_go_no_go'

export function useHifeCustomers(type?: HifeCustomerType) {
  return useQuery({
    queryKey: queryKeys.hife.customers(type),
    queryFn: async (): Promise<HifeCustomerListItem[]> => {
      const q = supabase
        .from('customers')
        .select(LIST_SELECT)
        .is('deleted_at', null)
        .in('customer_type', type ? [type] : ['clinic', 'pharmacy'])
        .order('name')

      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as HifeCustomerListItem[]
    },
  })
}
