import type { AppRole } from '../../types'

/** Manage employee records (add, edit, activate/deactivate, import) and payroll runs. */
export const PAYROLL_HR_MANAGE_ROLES: readonly AppRole[] = [
  'hr_admin',
  'accountant',
  'ceo',
  'admin',
] as const

export function canManagePayrollStaff(role: AppRole | null | undefined): boolean {
  return role != null && (PAYROLL_HR_MANAGE_ROLES as readonly string[]).includes(role)
}

/** @deprecated Use canManagePayrollStaff */
export const PAYROLL_STAFF_MANAGE_ROLES = PAYROLL_HR_MANAGE_ROLES
