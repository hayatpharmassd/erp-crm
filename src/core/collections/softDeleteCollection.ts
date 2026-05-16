import { supabase } from '../../lib/supabase'

type CollectionTable = 'daily_collections' | 'due_collections'

const RPC_BY_TABLE: Record<CollectionTable, 'soft_delete_daily_collection' | 'soft_delete_due_collection'> = {
  daily_collections: 'soft_delete_daily_collection',
  due_collections: 'soft_delete_due_collection',
}

/** Soft-delete via SECURITY DEFINER RPC (avoids RLS WITH CHECK conflicts on deleted_at). */
export async function softDeleteCollection(table: CollectionTable, id: string): Promise<void> {
  const { error } = await supabase.rpc(RPC_BY_TABLE[table], { p_id: id })
  if (error) throw error
}
