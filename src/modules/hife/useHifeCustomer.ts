import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { generateDetailingStrategy } from './battlecard'
import { canSeePsychographics, isBlindFulfillmentRole } from './hifeCrmAccess'
import type { AppRole } from '../../types'
import type {
  HifeClinicAdminRow,
  HifeClinicFieldRow,
  HifePharmacyAdminRow,
  HifePharmacyFieldRow,
} from './types'

export function useHifeClinic(id: string | undefined, role: AppRole | null | undefined) {
  const psychographics = canSeePsychographics(role)

  return useQuery({
    queryKey: queryKeys.hife.clinic(id ?? '', psychographics),
    enabled: !!id,
    queryFn: async (): Promise<HifeClinicAdminRow | HifeClinicFieldRow> => {
      if (psychographics) {
        const { data, error } = await supabase
          .from('customers')
          .select('*')
          .eq('id', id!)
          .eq('customer_type', 'clinic')
          .is('deleted_at', null)
          .single()
        if (error) throw error
        const row = data as unknown as HifeClinicAdminRow
        const detailing_strategy =
          (await fetchStrategyFromBattlecard(id!)) ??
          generateDetailingStrategy(row.hustle_index, row.academic_pride)
        return { ...row, detailing_strategy }
      }

      const { data, error } = await supabase
        .from('v_hife_clinic_field')
        .select('*')
        .eq('id', id!)
        .single()
      if (error) throw error
      return data as unknown as HifeClinicFieldRow
    },
  })
}

export function useHifePharmacy(
  id: string | undefined,
  role: AppRole | null | undefined,
) {
  const blind = isBlindFulfillmentRole(role) && !canSeePsychographics(role)
  const adminView = canSeePsychographics(role)

  return useQuery({
    queryKey: queryKeys.hife.pharmacy(id ?? '', blind, adminView),
    enabled: !!id,
    queryFn: async (): Promise<HifePharmacyAdminRow | HifePharmacyFieldRow> => {
      if (adminView) {
        const { data, error } = await supabase
          .from('customers')
          .select('*')
          .eq('id', id!)
          .eq('customer_type', 'pharmacy')
          .is('deleted_at', null)
          .single()
        if (error) throw error
        return data as unknown as HifePharmacyAdminRow
      }

      const { data, error } = await supabase
        .from('v_hife_pharmacy_field')
        .select('*')
        .eq('id', id!)
        .single()
      if (error) throw error
      return data as unknown as HifePharmacyFieldRow
    },
  })
}

async function fetchStrategyFromBattlecard(customerId: string): Promise<string | null> {
  const { data } = await supabase
    .from('v_hife_customer_battlecard')
    .select('strategy_script')
    .eq('customer_id', customerId)
    .maybeSingle()
  return (data as { strategy_script?: string } | null)?.strategy_script ?? null
}

export function invalidateHifeCustomer(id: string) {
  queryClient.invalidateQueries({ queryKey: queryKeys.hife.clinic(id, true) })
  queryClient.invalidateQueries({ queryKey: queryKeys.hife.clinic(id, false) })
  queryClient.invalidateQueries({ queryKey: queryKeys.hife.pharmacy(id, true, true) })
  queryClient.invalidateQueries({ queryKey: queryKeys.hife.pharmacy(id, false, false) })
  queryClient.invalidateQueries({ queryKey: queryKeys.hife.all() })
}
