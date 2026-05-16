import type { Account } from '../../types'

export type CashLedger = 'cash_usd' | 'cash_ssp'

/** Map a chart-of-accounts row to a cashbook ledger when paying out physical cash. */
export function cashLedgerForAccount(account: Pick<Account, 'name' | 'currency'>): CashLedger | null {
  const name = account.name.toLowerCase()
  if (account.currency === 'USD' && (name.includes('cash') || name.includes('payroll'))) {
    return 'cash_usd'
  }
  if (account.currency === 'SSP' && name.includes('cash')) {
    return 'cash_ssp'
  }
  return null
}
