import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { CustodySubmission } from '../../types'

export interface CustodySubmissionRow extends CustodySubmission {
  from_profile: { full_name: string; email: string } | null
  to_profile:   { full_name: string; email: string } | null
}

export function useCustodySubmissions(status?: string) {
  return useQuery({
    queryKey: [...queryKeys.custody.submissions(), status ?? 'all'],
    queryFn: async (): Promise<CustodySubmissionRow[]> => {
      let q = supabase
        .from('custody_submissions')
        .select(`
          *,
          from_profile:profiles!custody_submissions_from_profile_id_fkey(full_name, email),
          to_profile:profiles!custody_submissions_to_profile_id_fkey(full_name, email)
        `)
        .order('created_at', { ascending: false })

      if (status) q = q.eq('status', status)

      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as CustodySubmissionRow[]
    },
  })
}
