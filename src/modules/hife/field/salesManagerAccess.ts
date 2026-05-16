import type { AppRole } from '@/types'

/** Joint visit scoring + manager tooling */
export const FIELD_COACH_MANAGER_ROLES: AppRole[] = [
  'wholesale_manager',
  'operations_manager',
  'admin',
  'ceo',
]

export function canUseDoctorCoachMode(role: AppRole | null): boolean {
  return !!role && FIELD_COACH_MANAGER_ROLES.includes(role)
}

export function canAccessIntegrityDashboard(role: AppRole | null): boolean {
  return !!role && FIELD_COACH_MANAGER_ROLES.includes(role)
}

export function canManagerTransferFacilities(role: AppRole | null): boolean {
  return !!role && FIELD_COACH_MANAGER_ROLES.includes(role)
}

export function canEditWeeklyManagerSummary(role: AppRole | null): boolean {
  return !!role && FIELD_COACH_MANAGER_ROLES.includes(role)
}
