import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { Product } from '../../types'

/** Active LTR-exclusive rows for CRM pickers (RLS also enforces for non-admin). */
export function useLtrProducts() {
  return useQuery({
    queryKey: queryKeys.hife.ltrProducts(),
    queryFn: async (): Promise<Product[]> => {
      const { data, error } = await supabase
        .from('products')
        .select(
          'id, brand_name, generic_name, is_ltr_exclusive, target_retail_price, min_wholesale_price, seeding_category',
        )
        .eq('is_ltr_exclusive', true)
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('brand_name')
      if (error) throw error
      return (data ?? []) as Product[]
    },
  })
}
