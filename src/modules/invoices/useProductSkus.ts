import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export interface ProductSkuOption {
  id: string
  brand_name: string
}

export function useProductSkus() {
  return useQuery({
    queryKey: ['product_skus_picker'],
    queryFn: async (): Promise<ProductSkuOption[]> => {
      const { data, error } = await supabase
        .from('products')
        .select('id, brand_name')
        .is('deleted_at', null)
        .order('brand_name')
        .limit(500)
      if (error) throw error
      return (data ?? []).map((p) => ({
        id: p.id,
        brand_name: p.brand_name ?? p.id.slice(0, 8),
      }))
    },
  })
}
