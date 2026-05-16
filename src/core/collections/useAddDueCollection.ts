import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useAuth } from '../../hooks/useAuth'
import { useForexStore } from '../../store/useForexStore'
import { computeAndInsertCashbookEntry } from '../../modules/cashbook/useAddCashbookEntry'
import { roleReceivesCustodyCash } from './custodyFromCollection'
import { invalidateCollectionQueries } from './invalidateCollectionQueries'
import { buildFifoInvoicePaymentLines } from '../../modules/invoices/buildFifoInvoicePaymentLines'
import { currentMonthLabel } from '../../lib/utils'
import type { Json } from '../../types/database'
import type { InvoiceAging } from '../../types'

export interface DueCollectionInput {
  date: string
  customer_name: string
  /** Links row to invoice customers for reconciliation (optional). */
  customer_id?: string | null
  amount_usd: number
  amount_ssp: number
  collection_type?: string
  notes?: string
}

function wmMonthSheetRef(): string {
  const d = new Date()
  return `Due sales ${d.toLocaleString('en-US', { month: 'long' })} ${d.getFullYear()}`
}

export function useAddDueCollection() {
  const { user, profile } = useAuth()
  const forexRate = useForexStore((s) => s.forexRate)

  return useMutation({
    mutationFn: async (input: DueCollectionInput) => {
      const uid = user?.id
      if (!uid) throw new Error('You must be signed in to record a due collection.')

      const hasCash = input.amount_usd > 0 || input.amount_ssp > 0
      const linkedCustomerId = input.customer_id?.trim() || null

      if (linkedCustomerId && hasCash) {
        const { data: openRows, error: invErr } = await supabase
          .from('v_invoice_aging')
          .select('*')
          .eq('customer_id', linkedCustomerId)
          .not('payment_status', 'in', '("paid","written_off")')
          .order('invoice_date', { ascending: true })

        if (invErr) throw invErr
        const openInvoices = (openRows ?? []) as unknown as InvoiceAging[]

        const { lines, unappliedUsd, unappliedSsp } = buildFifoInvoicePaymentLines(
          openInvoices,
          input.amount_usd,
          input.amount_ssp,
        )

        if (lines.length === 0) {
          throw new Error(
            'This client has no open invoice balance in the currencies you entered. Clear the invoice client to record field-only cash, or use Record Invoice Payment to allocate manually.',
          )
        }

        if (unappliedUsd > 0.009 || unappliedSsp > 0.009) {
          throw new Error(
            `Amount exceeds open invoice balance (unapplied USD ${unappliedUsd.toFixed(2)}, SSP ${unappliedSsp.toFixed(2)}). Reduce the amounts or clear the invoice client for field-only collection.`,
          )
        }

        const totalUSD = lines.filter((l) => l.currency === 'USD').reduce((s, l) => s + l.amount_applied, 0)
        const totalSSP = lines.filter((l) => l.currency === 'SSP').reduce((s, l) => s + l.amount_applied, 0)

        const notesCombined = [
          input.notes?.trim(),
          input.collection_type ? `Collection type: ${input.collection_type}` : null,
          'Recorded via Due Collection (linked client)',
        ]
          .filter(Boolean)
          .join(' · ')

        const { error: payErr } = await supabase.rpc('apply_invoice_payment', {
          p_payment_date: input.date,
          p_collected_by: uid,
          p_collector_name: profile?.full_name?.trim() || input.customer_name.trim() || '',
          p_total_amount_usd: totalUSD,
          p_total_amount_ssp: totalSSP,
          p_notes: notesCombined,
          p_wm_month_sheet: wmMonthSheetRef(),
          p_lines: lines as unknown as Json,
        })
        if (payErr) throw payErr

        if (roleReceivesCustodyCash(profile?.app_role) && (totalUSD > 0 || totalSSP > 0)) {
          const { error: cErr } = await supabase.rpc('receive_cash_from_erp', {
            p_profile_id: uid,
            p_amount_usd: totalUSD,
            p_amount_ssp: totalSSP,
            p_collection_date: input.date,
            p_forex_rate: forexRate ?? 1,
            p_skip_cashbook: true,
          })
          if (cErr) throw cErr
        }

        return { mode: 'invoice_payment' as const }
      }

      const { data, error } = await supabase
        .from('due_collections')
        .insert({
          date: input.date,
          customer_name: input.customer_name,
          customer_id: linkedCustomerId,
          amount_usd: input.amount_usd,
          amount_ssp: input.amount_ssp,
          outstanding_usd: input.amount_usd,
          collection_type: input.collection_type ?? null,
          notes: input.notes ?? null,
          collected_by: uid,
          collector_role: profile?.app_role ?? null,
          status: 'pending',
        })
        .select()
        .single()
      if (error) throw error

      const wmCustody = hasCash && roleReceivesCustodyCash(profile?.app_role) && user?.id

      if (wmCustody) {
        const rate = forexRate ?? 1
        const { error: rpcErr } = await supabase.rpc('receive_cash_from_erp', {
          p_profile_id: user.id,
          p_amount_usd: input.amount_usd,
          p_amount_ssp: input.amount_ssp,
          p_collection_date: input.date,
          p_forex_rate: rate,
          p_skip_cashbook: false,
        })
        if (rpcErr) throw rpcErr
      } else {
        const desc = `Due collection: ${input.customer_name}`
        try {
          if (input.amount_usd > 0) {
            await computeAndInsertCashbookEntry({
              ledger_type: 'due_usd',
              date: input.date,
              description: desc,
              amount_in: input.amount_usd,
              amount_out: 0,
              source: 'collection',
              source_id: data.id,
              created_by: user?.id ?? null,
            })
          }
          if (input.amount_ssp > 0) {
            await computeAndInsertCashbookEntry({
              ledger_type: 'due_ssp',
              date: input.date,
              description: desc,
              amount_in: input.amount_ssp,
              amount_out: 0,
              forex_rate_used: forexRate ?? null,
              source: 'collection',
              source_id: data.id,
              created_by: user?.id ?? null,
            })
          }
        } catch { /* best-effort */ }
      }

      return { mode: 'field_row' as const, row: data }
    },
    onSuccess: (result) => {
      invalidateCollectionQueries()
      queryClient.invalidateQueries({ queryKey: ['cashbook'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.invoicePayments.summary(currentMonthLabel()) })
      if (user?.id) {
        queryClient.invalidateQueries({ queryKey: queryKeys.custody.balance(user.id) })
      }
      if (result?.mode === 'invoice_payment') {
        toast.success('Due collection applied to open invoices (same flow as Record Invoice Payment).')
      } else {
        toast.success('Due collection recorded.')
      }
    },
  })
}
