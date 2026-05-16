/** Wholesale-pharma extensions — regenerate from DB when migration is applied. */

export type SalesDocumentType =
  | 'quotation'
  | 'proforma'
  | 'tax_invoice'
  | 'packing_list'
  | 'delivery_note'

export type SalesDocumentStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'converted'
  | 'picked'
  | 'shipped'
  | 'delivered'
  | 'cancelled'
  | 'void'

export type InvoicePaymentTerms = 'cash' | 'credit' | 'partial'

export interface WholesaleDashboardOverview {
  cash_to_collect: {
    target_usd: number
    target_ssp: number
    collected_today_usd: number
    remaining_usd: number
  }
  stock_out_risks: Array<{
    sku_id: string
    brand_name: string | null
    min_qty_lsu: number
    on_hand_lsu: number
  }>
  unreconciled_cash: Array<{
    rep_profile_id: string
    full_name: string | null
    app_role: string
    custody_usd: number
    custody_ssp: number
    custody_usd_equiv: number
  }>
}

export interface SalesDocument {
  id: string
  document_type: SalesDocumentType
  document_number: string
  status: SalesDocumentStatus
  customer_id: string
  parent_document_id: string | null
  invoice_id: string | null
  delivery_date: string | null
  total_amount: number
  created_at: string
  updated_at: string
}

export const DOCUMENT_PIPELINE: Array<{
  type: SalesDocumentType
  label: string
  next?: SalesDocumentType
}> = [
  { type: 'quotation', label: 'Quotation', next: 'proforma' },
  { type: 'proforma', label: 'Pro-forma', next: 'tax_invoice' },
  { type: 'tax_invoice', label: 'Tax Invoice', next: 'packing_list' },
  { type: 'packing_list', label: 'Packing List', next: 'delivery_note' },
  { type: 'delivery_note', label: 'Delivery Note' },
]
