import type { AppRole } from '../../types'

/** Roles that may call receive_cash_from_erp (WM custody + optional cashbook). */
export function roleReceivesCustodyCash(role: AppRole | null | undefined): boolean {
  return role === 'wholesale_manager' || role === 'admin'
}
