/** Single source of truth for wayfinding + command palette (paths match React Router). */
export interface AppRouteMeta {
  /** Path segment after `/`; empty string = home dashboard */
  path: string
  title: string
  section: string
  keywords?: string[]
}

export const APP_ROUTE_REGISTRY: AppRouteMeta[] = [
  { path: '', title: 'Dashboard', section: 'Overview' },

  { path: 'forex', title: 'Forex rates', section: 'Operations', keywords: ['fx', 'exchange', 'rate'] },
  { path: 'collections/daily', title: 'Daily collections', section: 'Operations', keywords: ['field', 'cash'] },
  { path: 'collections/due', title: 'Due collections', section: 'Operations', keywords: ['due', 'field'] },
  { path: 'custody', title: 'Custody', section: 'Operations', keywords: ['cash in hand', 'submission'] },
  { path: 'ssp-exchange', title: 'SSP exchange', section: 'Operations', keywords: ['ssp'] },
  { path: 'cashbook', title: 'Cashbook', section: 'Operations', keywords: ['ledger', 'entries'] },
  { path: 'invoices', title: 'Invoices & customers', section: 'Operations', keywords: ['ar', 'customer', 'billing'] },
  { path: 'crm', title: 'HIFE CRM', section: 'Operations', keywords: ['hife', 'pharmacy', 'clinic', 'hcp', 'crm'] },
  { path: 'crm/field-visits', title: 'CRM field visits', section: 'Operations', keywords: ['research', 'market', 'intel'] },
  { path: 'crm/ugc', title: 'Product seeding & UGC tracker', section: 'Operations', keywords: ['ugc', 'influencer', 'marketing'] },

  { path: 'accounts', title: 'GL accounts', section: 'Finance', keywords: ['general ledger', 'chart'] },
  { path: 'transfers', title: 'Accounts & transfers', section: 'Finance', keywords: ['transfer', 'movement'] },
  { path: 'receivables', title: 'Receivables', section: 'Finance', keywords: ['ar', 'owed'] },
  { path: 'payables', title: 'Payables', section: 'Finance', keywords: ['ap', 'bills'] },
  { path: 'expenses', title: 'Expenses', section: 'Finance', keywords: ['spend', 'petty'] },
  { path: 'payroll', title: 'Payroll', section: 'Finance', keywords: ['salary', 'employees'] },
  { path: 'assets', title: 'Assets', section: 'Finance', keywords: ['fixed', 'depreciation'] },

  { path: 'reports/balance-sheet', title: 'Balance sheet', section: 'Reports', keywords: ['bs'] },
  { path: 'reports/trial-balance', title: 'Trial balance', section: 'Reports' },
  { path: 'reports/profit-and-loss', title: 'Income statement / P&L', section: 'Reports', keywords: ['p&l', 'pl', 'profit'] },
  { path: 'reports/cash-flow', title: 'Cash flow statement', section: 'Reports' },
  { path: 'reports/journal-entries', title: 'Journal entries', section: 'Reports', keywords: ['je'] },
  { path: 'reports/manual-journal', title: 'Manual journal entry', section: 'Reports' },
  { path: 'reports/reconciliation', title: 'Cash reconciliation', section: 'Reports', keywords: ['recon'] },
  { path: 'reports/bank-reconciliation', title: 'Bank reconciliation', section: 'Reports', keywords: ['bank'] },
  { path: 'reports/invoice-aging', title: 'Invoice aging', section: 'Reports', keywords: ['aging', 'ar'] },
  { path: 'reports/discrepancy', title: 'Discrepancy report', section: 'Reports' },

  { path: 'admin/users', title: 'User management', section: 'Administration', keywords: ['users', 'roles'] },
  { path: 'admin/audit-log', title: 'Audit log', section: 'Administration', keywords: ['history', 'activity'] },

  { path: 'settings', title: 'Settings', section: 'Workspace', keywords: ['modules', 'preferences'] },
  { path: 'settings/accounts', title: 'Chart of accounts', section: 'Workspace', keywords: ['coa', 'gl setup'] },
  { path: 'profile', title: 'Profile', section: 'Workspace', keywords: ['account', 'password', 'pin'] },
]

const SECTION_ORDER = [
  'Overview',
  'Operations',
  'Finance',
  'Reports',
  'Administration',
  'Workspace',
]

function normalizedPathname(pathname: string): string {
  const t = pathname.replace(/\/+$/, '')
  return t === '' ? '/' : t
}

/** Longest-prefix match so `/reports/trial-balance` wins over implicit parents. */
export function resolveAppRoute(pathname: string): AppRouteMeta | null {
  const norm = normalizedPathname(pathname)
  let best: AppRouteMeta | null = null
  let bestLen = -1
  for (const r of APP_ROUTE_REGISTRY) {
    const full = r.path === '' ? '/' : `/${r.path}`
    if (norm === full) {
      if (r.path.length >= bestLen) {
        best = r
        bestLen = r.path.length
      }
      continue
    }
    if (r.path !== '' && norm.startsWith(`${full}/`)) {
      if (r.path.length > bestLen) {
        best = r
        bestLen = r.path.length
      }
    }
  }
  return best
}

export function hrefForAppRoute(path: string): string {
  return path === '' ? '/' : `/${path}`
}

export function commandSearchBlob(r: AppRouteMeta): string {
  return [r.title, r.section, r.path, ...(r.keywords ?? [])].join(' ').toLowerCase()
}

export function sectionsInOrder(): string[] {
  const seen = new Set<string>()
  const ordered: string[] = []
  for (const s of SECTION_ORDER) {
    if (APP_ROUTE_REGISTRY.some((r) => r.section === s) && !seen.has(s)) {
      seen.add(s)
      ordered.push(s)
    }
  }
  for (const r of APP_ROUTE_REGISTRY) {
    if (!seen.has(r.section)) {
      seen.add(r.section)
      ordered.push(r.section)
    }
  }
  return ordered
}
