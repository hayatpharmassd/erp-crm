import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import type { CrmDoctor, CrmDoctorUpdate } from './crmDoctorTypes'

const DOCTOR_SELECT = '*'

export function useCrmDoctorsList() {
  return useQuery({
    queryKey: queryKeys.hife.crmDoctors(),
    queryFn: async (): Promise<CrmDoctor[]> => {
      const { data, error } = await supabase
        .from('crm_doctors')
        .select(DOCTOR_SELECT)
        .order('updated_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as CrmDoctor[]
    },
  })
}

export function useCrmDoctor(doctorId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.hife.crmDoctor(doctorId ?? ''),
    enabled: Boolean(doctorId),
    queryFn: async (): Promise<CrmDoctor> => {
      const { data, error } = await supabase
        .from('crm_doctors')
        .select(DOCTOR_SELECT)
        .eq('id', doctorId!)
        .maybeSingle()
      if (error) throw error
      if (!data) throw new Error('Doctor not found.')
      return data as CrmDoctor
    },
  })
}

export function useCrmDoctorMutations(doctorId?: string) {
  const qc = useQueryClient()

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: queryKeys.hife.crmDoctors() })
    if (doctorId) {
      await qc.invalidateQueries({ queryKey: queryKeys.hife.crmDoctor(doctorId) })
    }
  }

  const updateDoctor = useMutation({
    mutationFn: async (patch: CrmDoctorUpdate & { id: string }) => {
      const { id, ...rest } = patch
      const { error } = await supabase.from('crm_doctors').update(rest).eq('id', id)
      if (error) throw error
    },
    onSuccess: invalidate,
  })

  const createDoctor = useMutation({
    mutationFn: async (row: CrmDoctorUpdate & { created_by_profile_id?: string | null; assigned_rep_profile_id?: string | null }) => {
      const { error, data } = await supabase.from('crm_doctors').insert(row).select('id').single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: invalidate,
  })

  return { updateDoctor, createDoctor, invalidate }
}
