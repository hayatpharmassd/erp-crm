export type { Database } from './database'
export type { Json } from './database'
import type { Database } from './database'

// Table row types
export type Profile = Database['public']['Tables']['profiles']['Row']
export type Account = Database['public']['Tables']['accounts']['Row']
export type ForexRate = Database['public']['Tables']['forex_rates']['Row']
export type DailyCollection = Database['public']['Tables']['daily_collections']['Row']
export type DueCollection = Database['public']['Tables']['due_collections']['Row']
export type Transfer = Database['public']['Tables']['transfers']['Row']
export type AuditLog = Database['public']['Tables']['audit_log']['Row']
export type SystemSettings = Database['public']['Tables']['system_settings']['Row']
export type Receivable = Database['public']['Tables']['receivables']['Row']
export type Payable = Database['public']['Tables']['payables']['Row']
export type Expense = Database['public']['Tables']['expenses']['Row']
export type Employee = Database['public']['Tables']['employees']['Row']
export type PayrollRun = Database['public']['Tables']['payroll_runs']['Row']
export type PayrollRunItem = Database['public']['Tables']['payroll_run_items']['Row']
export type Product = Database['public']['Tables']['products']['Row']
export type Asset = Database['public']['Tables']['assets']['Row']
export type PettyCashFloat = Database['public']['Tables']['petty_cash_floats']['Row']
export type CashbookEntry = Database['public']['Tables']['cashbook_entries']['Row']
export type CustodyBalance = Database['public']['Tables']['custody_balances']['Row']
export type CustodySubmission = Database['public']['Tables']['custody_submissions']['Row']
export type SspExchange = Database['public']['Tables']['ssp_exchanges']['Row']
export type MonthlyReconciliation = Database['public']['Views']['v_monthly_reconciliation']['Row']
export type TrialBalanceRow = Database['public']['Views']['v_trial_balance']['Row']
export type ProfitAndLossRow = Database['public']['Views']['v_profit_and_loss']['Row']
export type PlDetailRow = Database['public']['Views']['v_pl_detail']['Row']
export type CashFlowRow = Database['public']['Views']['v_cash_flow']['Row']
export type BankJournalRow = Database['public']['Views']['v_bank_journal']['Row']
export type JournalEntry = Database['public']['Tables']['journal_entries']['Row']
export type JournalLine = Database['public']['Tables']['journal_lines']['Row']

// Insert types
export type ProfileInsert = Database['public']['Tables']['profiles']['Insert']
export type ProfileUpdate = Database['public']['Tables']['profiles']['Update']
export type AccountInsert = Database['public']['Tables']['accounts']['Insert']
export type ForexRateInsert = Database['public']['Tables']['forex_rates']['Insert']
export type DailyCollectionInsert = Database['public']['Tables']['daily_collections']['Insert']
export type DueCollectionInsert = Database['public']['Tables']['due_collections']['Insert']
export type TransferInsert = Database['public']['Tables']['transfers']['Insert']

// Update types
export type DailyCollectionUpdate = Database['public']['Tables']['daily_collections']['Update']
export type DueCollectionUpdate = Database['public']['Tables']['due_collections']['Update']
export type AccountUpdate = Database['public']['Tables']['accounts']['Update']

// Enums
export type AppRole = Database['public']['Enums']['app_role']
export type AccountType = Database['public']['Enums']['account_type']
export type Currency = Database['public']['Enums']['currency']
export type DailyCollectionStatus = Database['public']['Enums']['daily_collection_status']
export type DueCollectionStatus = Database['public']['Enums']['due_collection_status']
export type AuditAction = Database['public']['Enums']['audit_action']
export type ReceivableStatus = Database['public']['Enums']['receivable_status']
export type PayableStatus = Database['public']['Enums']['payable_status']
export type ExpenseStatus = Database['public']['Enums']['expense_status']
export type PayrollStatus = Database['public']['Enums']['payroll_status']

// ── Invoice module types (generated from DB schema) ──

export type Customer = Database['public']['Tables']['customers']['Row']
export type Invoice  = Database['public']['Tables']['invoices']['Row']
export type InvoicePayment     = Database['public']['Tables']['invoice_payments']['Row']
export type InvoicePaymentLine = Database['public']['Tables']['invoice_payment_lines']['Row']

// View types — fields are nullable in the DB view but treated as non-null in UI code.
// Cast with `as unknown as CustomerOutstanding[]` after fetching.
export interface CustomerOutstanding {
  id: string
  name: string
  customer_type: string
  contact_number: string | null
  location: string | null
  is_active: boolean
  total_invoices: number
  open_invoices: number
  total_outstanding: number
  oldest_due_date: string | null
  latest_due_date: string | null
}

export interface InvoiceAging {
  id: string
  customer_id: string
  invoice_number: string
  invoice_date: string
  due_date: string | null
  total_amount: number
  total_paid: number
  balance_due: number
  currency: string
  payment_status: string
  location: string | null
  sell_note: string | null
  staff_note: string | null
  source: string
  erp_invoice_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  customer_name: string
  customer_type: string
  contact_number: string | null
  days_outstanding: number
  aging_bucket: string
}

// ── End invoice module types ──

// Role hierarchy — higher index = more access
export const ROLE_HIERARCHY: AppRole[] = [
  'pos_attendant',
  'cashier',
  'store_manager',
  'sales_representative',
  'marketing_representative',
  'wholesale_manager',
  'operations_manager',
  'accounting_assistant',
  'accountant',
  'auditor',
  'hr_admin',
  'ceo',
  'admin',
]

export function hasMinRole(userRole: AppRole | null, minRole: AppRole): boolean {
  if (!userRole) return false
  return ROLE_HIERARCHY.indexOf(userRole) >= ROLE_HIERARCHY.indexOf(minRole)
}
