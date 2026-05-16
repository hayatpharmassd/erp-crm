import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import Badge, { type BadgeVariant } from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatCurrency } from '@/lib/utils'
import type { Account } from '../../types'

function typeVariant(t: Account['type']): BadgeVariant {
  return t === 'asset' ? 'green' : t === 'liability' ? 'red' : t === 'equity' ? 'purple' : t === 'revenue' ? 'blue' : 'gray'
}

interface Props { accounts: Account[]; isLoading: boolean }

export default function AccountsTable({ accounts, isLoading }: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!accounts.length) return <EmptyState message="No accounts found." />

  return (
    <>
      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {accounts.map((a) => (
          <div key={a.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium">{a.name}</span>
              <span className="font-mono font-semibold tabular-nums">{formatCurrency(a.balance, a.currency)}</span>
            </div>
            <div className="flex gap-2 items-center">
              <Badge label={a.type} variant={typeVariant(a.type)} />
              <span className="text-xs text-muted-foreground">{a.currency}</span>
              {a.is_system && <span className="text-xs text-muted-foreground/60">System</span>}
            </div>
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead className="text-right">Balance</TableHead>
              <TableHead>System</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="font-medium">{a.name}</TableCell>
                <TableCell><Badge label={a.type} variant={typeVariant(a.type)} /></TableCell>
                <TableCell className="text-muted-foreground">{a.currency}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{formatCurrency(a.balance, a.currency)}</TableCell>
                <TableCell className="text-muted-foreground/60 text-xs">{a.is_system ? '●' : ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
