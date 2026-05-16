import type { AppRole } from '../../types'

/** Roles that may view and manage internal employee savings (payable_kind = employee_savings). */
export const EMPLOYEE_SAVINGS_FINANCE_ROLES: readonly AppRole[] = [
  'admin',
  'ceo',
  'accountant',
  'hr_admin',
  'auditor',
] as const

export function canManageEmployeeSavings(role: AppRole | null | undefined): boolean {
  return role != null && (EMPLOYEE_SAVINGS_FINANCE_ROLES as readonly string[]).includes(role)
}
