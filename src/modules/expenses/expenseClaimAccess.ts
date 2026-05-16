import type { AppRole } from '../../types'

/** Roles that see the full Expenses module (direct entries, petty cash, approvals). */
export const EXPENSES_FULL_ACCESS_ROLES: AppRole[] = [
  'accounting_assistant',
  'accountant',
  'auditor',
  'ceo',
  'admin',
]

export const EXPENSE_CLAIM_APPROVE_ROLES: AppRole[] = ['accountant', 'admin', 'ceo']

/** Every signed-in employee may submit a claim (AA, CEO, cashier, etc.). */
export function canSubmitExpenseClaim(role: AppRole | null): boolean {
  return role !== null
}

export function canAccessFullExpensesPage(role: AppRole | null): boolean {
  return role !== null && EXPENSES_FULL_ACCESS_ROLES.includes(role)
}

export function canApproveExpenses(role: AppRole | null): boolean {
  return role !== null && EXPENSE_CLAIM_APPROVE_ROLES.includes(role)
}

export function canPayExpenseClaims(role: AppRole | null): boolean {
  return role === 'accounting_assistant'
}

/** Claim-only expenses UI (no petty cash / finance totals). */
export function isExpenseClaimSubmitterOnly(role: AppRole | null): boolean {
  return canSubmitExpenseClaim(role) && !canAccessFullExpensesPage(role)
}
