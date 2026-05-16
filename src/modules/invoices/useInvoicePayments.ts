import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { InvoicePayment } from '../../types'

export interface InvoicePaymentWithLines extends InvoicePayment {
  invoice_payment_lines: {
    id: string
    invoice_id: string
    amount_applied: number
    currency: string
    invoices: { invoice_number: string } | null
  }[]
}

export function useInvoicePayments() {
  return useQuery({
    queryKey: queryKeys.invoicePayments.all(),
    queryFn: async (): Promise<InvoicePaymentWithLines[]> => {
      const { data, error } = await supabase
        .from('invoice_payments')
        .select(`
          *,
          invoice_payment_lines (
            id, invoice_id, amount_applied, currency,
            invoices ( invoice_number )
          )
        `)
        .is('deleted_at', null)
        .order('payment_date', { ascending: false })
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as InvoicePaymentWithLines[]
    },
  })
}

export function useInvoicePaymentsSummary(month: string) {
  return useQuery({
    queryKey: queryKeys.invoicePayments.summary(month),
    queryFn: async (): Promise<{ total_usd: number; total_ssp: number; count: number }> => {
      const { data, error } = await supabase
        .from('invoice_payments')
        .select('total_amount_usd, total_amount_ssp')
        .eq('status', 'confirmed')
        .gte('payment_date', `${month}-01`)
        .lte('payment_date', `${month}-31`)
      if (error) throw error
      const rows = (data ?? []) as { total_amount_usd: number; total_amount_ssp: number }[]
      return {
        total_usd: rows.reduce((s, r) => s + (r.total_amount_usd ?? 0), 0),
        total_ssp: rows.reduce((s, r) => s + (r.total_amount_ssp ?? 0), 0),
        count: rows.length,
      }
    },
  })
}
