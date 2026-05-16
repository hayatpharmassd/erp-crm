import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Product } from '../../types'

/** Full catalog for admin/CEO registry page (includes wholesale rows). */
export function useProductsRegistry(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.hife.productsRegistry(),
    enabled,
    queryFn: async (): Promise<Product[]> => {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .is('deleted_at', null)
        .order('brand_name')
      if (error) throw error
      return (data ?? []) as Product[]
    },
  })
}
