import type { ModulesEnabled } from '../../store/useSettingsStore'

/** Product domain master switches */
export type DomainKey = 'erp' | 'accounting' | 'crm' | 'hr' | 'pharma'

/** Leaf module keys stored in system_settings.modules_enabled */
export type LeafModuleKey =
  | 'forex'
  | 'daily_collections'
  | 'due_collections'
  | 'invoices'
  | 'cashbook'
  | 'accounts'
  | 'transfers'
  | 'receivables'
  | 'payables'
  | 'expenses'
  | 'assets'
  | 'reports'
  | 'audit'
  | 'payroll'
  | 'hife_crm'
  | 'pharma_erp'

export type ModuleToggleKey = DomainKey | LeafModuleKey

export interface ModuleDefinition {
  key: LeafModuleKey
  label: string
  description: string
}

export interface DomainGroup {
  id: DomainKey
  title: string
  description: string
  domainKey: DomainKey
  modules: ModuleDefinition[]
}

/** Master list: ERP, Accounting, CRM, HR — each with org-wide and per-user child toggles. */
export const DOMAIN_GROUPS: DomainGroup[] = [
  {
    id: 'erp',
    title: 'ERP',
    description: 'Wholesale operations — rates, collections, and invoicing.',
    domainKey: 'erp',
    modules: [
      { key: 'forex', label: 'Forex rates', description: 'USD/SSP exchange rate management' },
      { key: 'daily_collections', label: 'Daily collections', description: 'Record daily cash collections' },
      { key: 'due_collections', label: 'Due collections', description: 'Track and collect overdue amounts' },
      { key: 'invoices', label: 'Invoices', description: 'Customer invoicing and billing' },
    ],
  },
  {
    id: 'accounting',
    title: 'Accounting',
    description: 'General ledger, cashbook, payables, receivables, and financial reports.',
    domainKey: 'accounting',
    modules: [
      { key: 'cashbook', label: 'Cashbook & custody', description: 'Cash ledgers, custody, SSP exchange, reconciliation' },
      { key: 'accounts', label: 'Accounts', description: 'Balance sheet account balances' },
      { key: 'transfers', label: 'Transfers', description: 'Move funds between accounts' },
      { key: 'receivables', label: 'Receivables', description: 'Outstanding customer balances' },
      { key: 'payables', label: 'Payables', description: 'Supplier and vendor payables' },
      { key: 'expenses', label: 'Expenses & claims', description: 'Operating expenses and staff claims' },
      { key: 'assets', label: 'Fixed assets', description: 'Asset register and depreciation' },
      { key: 'reports', label: 'Financial reports', description: 'P&L, balance sheet, trial balance, cash flow, etc.' },
      { key: 'audit', label: 'Audit log (sidebar)', description: 'Show audit log in navigation' },
    ],
  },
  {
    id: 'hr',
    title: 'HR',
    description: 'Payroll, roster, payslips, and HR workspace (staff/login linkage).',
    domainKey: 'hr',
    modules: [
      { key: 'payroll', label: 'Payroll', description: 'Staff payroll and payslips' },
    ],
  },
  {
    id: 'crm',
    title: 'CRM',
    description: 'HIFE field CRM — medical reps, pharmacies, and commitments.',
    domainKey: 'crm',
    modules: [
      { key: 'hife_crm', label: 'HIFE CRM', description: 'Pharmacy/clinic CRM and sales commitments' },
    ],
  },
  {
    id: 'pharma',
    title: 'Pharma ERP',
    description:
      'GxP inventory, GS1 scanning, cold-chain logistics, and batch genealogy (standalone industry module).',
    domainKey: 'pharma',
    modules: [
      {
        key: 'pharma_erp',
        label: 'Pharma ERP core',
        description: 'Warehouse scan, stock batches, delivery notes, immutable GxP audit',
      },
    ],
  },
]

/** @deprecated Use DOMAIN_GROUPS — kept for components that iterate flat sections. */
export const MODULE_GROUPS = DOMAIN_GROUPS.map((d) => ({
  id: d.id,
  title: d.title,
  description: d.description,
  modules: d.modules,
}))

export const LEAF_MODULE_KEYS: LeafModuleKey[] = DOMAIN_GROUPS.flatMap((d) =>
  d.modules.map((m) => m.key),
)

export const DOMAIN_KEYS: DomainKey[] = DOMAIN_GROUPS.map((d) => d.domainKey)

export const ALL_MODULE_KEYS: ModuleToggleKey[] = [
  ...DOMAIN_KEYS,
  ...LEAF_MODULE_KEYS,
]

const LEAF_TO_DOMAIN: Record<LeafModuleKey, DomainKey> = {
  forex: 'erp',
  daily_collections: 'erp',
  due_collections: 'erp',
  invoices: 'erp',
  cashbook: 'accounting',
  accounts: 'accounting',
  transfers: 'accounting',
  receivables: 'accounting',
  payables: 'accounting',
  expenses: 'accounting',
  assets: 'accounting',
  reports: 'accounting',
  audit: 'accounting',
  payroll: 'hr',
  hife_crm: 'crm',
  pharma_erp: 'pharma',
}

export function getDomainForModule(key: string): DomainKey | null {
  if ((DOMAIN_KEYS as string[]).includes(key)) return key as DomainKey
  return LEAF_TO_DOMAIN[key as LeafModuleKey] ?? null
}

export function isDomainKey(key: string): key is DomainKey {
  return (DOMAIN_KEYS as string[]).includes(key)
}

export function isLeafModuleKey(key: string): key is LeafModuleKey {
  return (LEAF_MODULE_KEYS as string[]).includes(key)
}

export function defaultModulesDraft(): ModulesEnabled {
  const draft: ModulesEnabled = {}
  for (const key of ALL_MODULE_KEYS) {
    draft[key] = true
  }
  return draft
}

export function mergeModulesDraft(stored: ModulesEnabled | null | undefined): ModulesEnabled {
  const base = defaultModulesDraft()
  if (!stored) return base
  for (const key of ALL_MODULE_KEYS) {
    if (typeof stored[key] === 'boolean') {
      base[key] = stored[key]
    }
  }
  if (stored.company_name) {
    base.company_name = stored.company_name
  }
  if (stored.industry_type) {
    base.industry_type = stored.industry_type
  }
  return base
}

export function domainLabel(key: DomainKey): string {
  return DOMAIN_GROUPS.find((d) => d.domainKey === key)?.title ?? key
}

export function moduleLabel(key: ModuleToggleKey | LeafModuleKey | string): string {
  if (isDomainKey(key)) return domainLabel(key)
  for (const d of DOMAIN_GROUPS) {
    const m = d.modules.find((x) => x.key === key)
    if (m) return m.label
  }
  return String(key).replace(/_/g, ' ')
}

/** Org-wide: domain master + leaf toggle must both be on (unknown keys default on). */
export function isOrgModuleEnabled(
  enabled: ModulesEnabled | null | undefined,
  module: string,
): boolean {
  if (!enabled) return true
  const domain = getDomainForModule(module)
  if (domain && enabled[domain] === false) return false
  if (typeof enabled[module] === 'undefined') return true
  return enabled[module] !== false
}

export function leafKeysForDomain(domain: DomainKey): LeafModuleKey[] {
  return DOMAIN_GROUPS.find((d) => d.domainKey === domain)?.modules.map((m) => m.key) ?? []
}
