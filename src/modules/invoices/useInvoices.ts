import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { InvoiceAging } from '../../types'

export type InvoicePaymentBucket = '' | 'fully_paid' | 'partially_paid' | 'overdue'

interface InvoicesParams {
  statusFilter?: string
  agingFilter?: string
  customerTypeFilter?: string
  customerId?: string
  paymentBucket?: InvoicePaymentBucket
}

export function useInvoices({
  statusFilter = '',
  agingFilter = '',
  customerTypeFilter = '',
  customerId = '',
  paymentBucket = '',
}: InvoicesParams = {}) {
  return useQuery({
    queryKey: queryKeys.invoices.aging(statusFilter, agingFilter, customerTypeFilter, customerId, paymentBucket),
    queryFn: async (): Promise<InvoiceAging[]> => {
      let q = supabase
        .from('v_invoice_aging')
        .select('*')
        .order('invoice_date', { ascending: true })

      if (customerId)         q = q.eq('customer_id', customerId)
      if (agingFilter)        q = q.eq('aging_bucket', agingFilter)
      if (customerTypeFilter) q = q.eq('customer_type', customerTypeFilter)
      if (statusFilter)       q = q.eq('payment_status', statusFilter)

      if (paymentBucket === 'fully_paid') {
        q = q.eq('payment_status', 'paid')
      } else if (paymentBucket === 'partially_paid') {
        q = q.eq('payment_status', 'partial')
      } else if (paymentBucket === 'overdue') {
        const today = new Date().toISOString().slice(0, 10)
        q = q.gt('balance_due', 0).lt('due_date', today)
      }

      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as unknown as InvoiceAging[]
    },
  })
}

export function useCustomerInvoices(customerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.invoices.byCustomer(customerId ?? ''),
    enabled: !!customerId,
    queryFn: async (): Promise<InvoiceAging[]> => {
      const { data, error } = await supabase
        .from('v_invoice_aging')
        .select('*')
        .eq('customer_id', customerId!)
        .not('payment_status', 'in', '("paid","written_off")')
        .order('invoice_date', { ascending: true })
      if (error) throw error
      return (data ?? []) as unknown as InvoiceAging[]
    },
  })
}

export interface InvoiceWithPayments {
  id: string
  invoice_number: string
  invoice_date: string
  total_amount: number
  total_paid: number
  balance_due: number | null
  currency: string
  payment_status: string
  sell_note: string | null
  invoice_payment_lines: Array<{
    id: string
    amount_applied: number
    currency: string
    created_at: string
    invoice_payments: {
      id: string
      payment_date: string
      collector_name: string | null
      wm_month_sheet: string | null
    } | null
  }>
}

export function useCustomerAllInvoices(customerId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.invoices.allByCustomer(customerId ?? ''),
    enabled: !!customerId,
    queryFn: async (): Promise<InvoiceWithPayments[]> => {
      const { data, error } = await supabase
        .from('invoices')
        .select(`
          id, invoice_number, invoice_date,
          total_amount, total_paid, balance_due,
          currency, payment_status, sell_note,
          invoice_payment_lines (
            id, amount_applied, currency, created_at,
            invoice_payments ( id, payment_date, collector_name, wm_month_sheet )
          )
        `)
        .eq('customer_id', customerId!)
        .order('invoice_date', { ascending: true })
      if (error) throw error
      return (data ?? []) as unknown as InvoiceWithPayments[]
    },
  })
}
