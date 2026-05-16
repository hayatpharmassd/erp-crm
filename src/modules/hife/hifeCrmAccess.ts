import type { AppRole } from '../../types'

/** Roles that may open HIFE CRM when the org module is enabled. */
export const HIFE_CRM_NAV_ROLES: readonly AppRole[] = [
  'admin',
  'ceo',
  'hr_admin',
  'accountant',
  'accounting_assistant',
  'wholesale_manager',
  'operations_manager',
  'cashier',
  'sales_representative',
  'marketing_representative',
] as const

/** Black Box: psychographic scores visible only to executive oversight. */
export function canSeePsychographics(role: AppRole | null | undefined): boolean {
  return role === 'admin' || role === 'ceo'
}

/** Architecture §2.1 — executives may review clinic CRM without on-site GPS. */
export function canBypassClinicGeoFence(role: AppRole | null | undefined): boolean {
  return role === 'admin' || role === 'ceo'
}

/** Field roles that see battlecard text only (no numeric psychographics). */
export function canSeeDetailingStrategyOnly(role: AppRole | null | undefined): boolean {
  if (!role) return false
  if (canSeePsychographics(role)) return true
  return (HIFE_CRM_NAV_ROLES as readonly string[]).includes(role)
}

/** SR blind fulfillment — no linked clinic identity on pharmacy profile. */
export function isBlindFulfillmentRole(role: AppRole | null | undefined): boolean {
  return (
    role === 'cashier' ||
    role === 'wholesale_manager' ||
    role === 'operations_manager' ||
    role === 'sales_representative'
  )
}

export function canAccessHifeCrmNav(role: AppRole | null | undefined): boolean {
  return role != null && (HIFE_CRM_NAV_ROLES as readonly string[]).includes(role)
}

/** Manager may set manual A/B/C override on Doctor CRM profiles. */
export function canManageDoctorClassification(role: AppRole | null | undefined): boolean {
  return (
    role === 'admin' ||
    role === 'ceo' ||
    role === 'wholesale_manager' ||
    role === 'operations_manager'
  )
}
