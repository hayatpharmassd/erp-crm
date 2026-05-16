import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { CustomerOutstanding, Customer } from '../../types'

export function useCustomers() {
  return useQuery({
    queryKey: queryKeys.customers.outstanding(),
    queryFn: async (): Promise<CustomerOutstanding[]> => {
      const { data, error } = await supabase
        .from('v_customer_outstanding')
        .select('*')
        .gt('total_invoices', 0)
        .order('total_outstanding', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as CustomerOutstanding[]
    },
  })
}

export function useAllCustomers() {
  return useQuery({
    queryKey: queryKeys.customers.all(),
    queryFn: async (): Promise<Pick<Customer, 'id' | 'name' | 'contact_number' | 'location' | 'customer_type'>[]> => {
      const { data, error } = await supabase
        .from('customers')
        .select('id, name, contact_number, location, customer_type')
        .eq('is_active', true)
        .order('name')
      if (error) throw error
      return (data ?? []) as Pick<Customer, 'id' | 'name' | 'contact_number' | 'location' | 'customer_type'>[]
    },
  })
}
