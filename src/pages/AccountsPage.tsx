import { useAccounts } from '../core/accounts/useAccounts'
import AccountsTable from '../core/accounts/AccountsTable'

export default function AccountsPage() {
  const { data: accounts = [], isLoading } = useAccounts()

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Accounts</h1>
        <p className="text-sm text-muted-foreground mt-1">All ledger accounts and current balances</p>
      </div>
      <AccountsTable accounts={accounts} isLoading={isLoading} />
    </div>
  )
}
