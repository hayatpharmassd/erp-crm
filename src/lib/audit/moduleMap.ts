import type { AuditModule } from './types'

const TABLE_MODULE: Record<string, AuditModule> = {
  invoices: 'CRM',
  invoice_payments: 'CRM',
  invoice_payment_lines: 'CRM',
  customers: 'CRM',
  receivables: 'CRM',
  accounts: 'FIN',
  transfers: 'FIN',
  cashbook_entries: 'FIN',
  journal_entries: 'FIN',
  journal_lines: 'FIN',
  payables: 'FIN',
  forex_rates: 'FIN',
  employees: 'HR',
  payroll_runs: 'HR',
  payroll_run_items: 'HR',
  petty_cash_floats: 'HR',
  daily_collections: 'OPS',
  due_collections: 'OPS',
  custody_submissions: 'OPS',
  custody_balances: 'OPS',
  ssp_exchanges: 'OPS',
  profiles: 'SYS',
  notifications: 'SYS',
  system_settings: 'SYS',
  expenses: 'ERP',
  assets: 'ERP',
}

export function moduleForTable(tableName: string): AuditModule {
  return TABLE_MODULE[tableName] ?? 'ERP'
}
