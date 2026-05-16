import { useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { invalidateCollectionQueries } from './collections/invalidateCollectionQueries'

/**
 * Mounts exactly one Supabase Realtime channel for the whole app.
 * All table-level invalidations are centralised here so that per-hook
 * useEffect subscriptions (which were created once per hook *instance*)
 * are eliminated. Render this once inside AppLayout.
 */
export default function RealtimeSync() {
  useEffect(() => {
    const channel = supabase
      .channel('app_realtime_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cashbook_entries' }, () => {
        queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'custody_balances' }, () => {
        queryClient.invalidateQueries({ queryKey: ['custody', 'balance'] })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'custody_submissions' }, () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.submissions() })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'daily_collections' }, () => {
        invalidateCollectionQueries()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'due_collections' }, () => {
        invalidateCollectionQueries()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'accounts' }, () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() })
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoice_payments' }, () => {
        queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.all() })
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [])

  return null
}
