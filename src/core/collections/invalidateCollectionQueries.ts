import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

/** Refetch list + dashboard totals after daily/due collection changes. */
export function invalidateCollectionQueries() {
  queryClient.invalidateQueries({ queryKey: queryKeys.dailyCollections.all() })
  queryClient.invalidateQueries({ queryKey: queryKeys.dueCollections.all() })
  queryClient.invalidateQueries({ queryKey: ['daily_collections_today_wm'] })
  queryClient.invalidateQueries({ queryKey: ['daily_collections_today'] })
  queryClient.invalidateQueries({ queryKey: ['collections_today_aa'] })
  queryClient.invalidateQueries({ queryKey: ['wm_due_collections_month'] })
}
