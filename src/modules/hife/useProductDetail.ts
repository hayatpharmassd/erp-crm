import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import type { Product } from '@/types'

export type ProductDetail = Product & {
  regulatory_status?: string | null
  feature_1?: string | null
  benefit_1?: string | null
  feature_2?: string | null
  benefit_2?: string | null
  feature_3?: string | null
  benefit_3?: string | null
  strength_label?: string | null
  country_of_origin?: string | null
}

export function useProductDetail(productId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKeys.hife.productDetail(productId ?? ''),
    enabled: enabled && Boolean(productId),
    queryFn: async (): Promise<ProductDetail> => {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('id', productId!)
        .is('deleted_at', null)
        .maybeSingle()
      if (error) throw error
      if (!data) throw new Error('Product not found.')
      return data as ProductDetail
    },
  })
}
