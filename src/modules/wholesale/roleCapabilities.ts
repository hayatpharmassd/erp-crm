import type { AppRole } from '@/types'

/** Wholesale ERP role matrix (Product spec). */
export type WholesaleRole = 'sales_rep' | 'store_manager' | 'admin_finance'

export function resolveWholesaleRole(role: AppRole | null | undefined): WholesaleRole | null {
  switch (role) {
    case 'sales_representative':
    case 'marketing_representative':
      return 'sales_rep'
    case 'store_manager':
      return 'store_manager'
    case 'admin':
    case 'ceo':
    case 'accountant':
    case 'accounting_assistant':
    case 'auditor':
    case 'wholesale_manager':
    case 'operations_manager':
      return 'admin_finance'
    default:
      return null
  }
}

export function canSeeOrgFinancialTruth(role: AppRole | null | undefined): boolean {
  return resolveWholesaleRole(role) === 'admin_finance'
}

export function canManagePackingAndStockTake(role: AppRole | null | undefined): boolean {
  const w = resolveWholesaleRole(role)
  return w === 'store_manager' || w === 'admin_finance'
}

export function canSeeOwnCollectionsOnly(role: AppRole | null | undefined): boolean {
  return resolveWholesaleRole(role) === 'sales_rep'
}
