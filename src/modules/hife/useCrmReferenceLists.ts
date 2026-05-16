import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import type { CrmReferenceListItem, CrmReferenceListKey } from './crmDoctorTypes'

export function useCrmReferenceLists() {
  return useQuery({
    queryKey: queryKeys.hife.crmReferenceLists(),
    queryFn: async (): Promise<Record<CrmReferenceListKey, string[]>> => {
      const { data, error } = await supabase
        .from('crm_reference_list_items')
        .select('list_key, label, sort_order')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
      if (error) throw error

      const buckets: Record<CrmReferenceListKey, string[]> = {
        medical_specialty: [],
        major_tribe: [],
        major_county: [],
        workplace_type: [],
      }

      for (const row of (data ?? []) as Pick<CrmReferenceListItem, 'list_key' | 'label'>[]) {
        const key = row.list_key as CrmReferenceListKey
        if (key in buckets) buckets[key].push(row.label)
      }
      return buckets
    },
  })
}
