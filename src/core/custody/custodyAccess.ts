import type { AppRole } from '../../types'
import { hasMinRole, ROLE_HIERARCHY } from '../../types'

/** Admin + CEO bypass territory/payroll-employee gates on MR/SR dashboards (org-wide read). */
export function isCommercialOrgOversight(role: AppRole | null | undefined): boolean {
  return role === 'admin' || role === 'ceo'
}

/** Sidebar: these roles see every nav item that passes org module toggles (no per-role allowlists). */
export function hasSuperuserSidebarAccess(role: AppRole | null | undefined): boolean {
  return role === 'admin' || role === 'ceo'
}

/** Exec-style roles (explicit list for nav and docs). */
export const CUSTODY_OVERSIGHT_ROLES: AppRole[] = [
  'admin',
  'ceo',
  'auditor',
  'accountant',
  'operations_manager',
]

/** Roles that may appear in the sidebar for Cash Custody (oversight + workflow). */
export const CUSTODY_NAV_ROLES: AppRole[] = [
  'wholesale_manager',
  'accounting_assistant',
  ...CUSTODY_OVERSIGHT_ROLES,
]

type SessionLike = { user?: { app_metadata?: Record<string, unknown> } } | null | undefined

/**
 * Prefer `profiles.app_role`, then store `role`, then JWT `app_metadata.app_role`
 * (store can lag right after sign-in; JWT is updated on refresh).
 */
export function effectiveAppRole(
  profile: { app_role: AppRole } | null | undefined,
  role: AppRole | null | undefined,
  session?: SessionLike,
): AppRole | null {
  if (profile?.app_role) return profile.app_role
  if (role) return role
  const raw = session?.user?.app_metadata?.app_role
  if (typeof raw === 'string') {
    const t = raw.trim().toLowerCase()
    if ((ROLE_HIERARCHY as readonly string[]).includes(t)) return t as AppRole
  }
  return null
}

/** Org-wide custody snapshot on /custody: ops manager and above (excludes WM & cashier by hierarchy). */
export function canViewCustodyOrgOverview(r: AppRole | null | undefined): boolean {
  return hasMinRole(r ?? null, 'operations_manager')
}

/** Sidebar / module bypass for /custody when cashbook module is off. */
export function custodyNavBypassCashbookModule(r: AppRole | null | undefined): boolean {
  return r === 'wholesale_manager' || canViewCustodyOrgOverview(r)
}
