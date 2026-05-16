import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useAccounts } from '../core/accounts/useAccounts'
import { useTransfers } from '../core/accounts/useTransfers'
import AccountsTable from '../core/accounts/AccountsTable'
import TransferModal from '../core/accounts/TransferModal'
import EmptyState from '../components/ui/EmptyState'
import Pagination from '../components/ui/Pagination'
import Spinner from '../components/ui/Spinner'
import { useAuth } from '../hooks/useAuth'
import { formatCurrency, formatDate } from '../lib/utils'

const PAGE_SIZE = 25

export default function TransfersPage() {
  const [showModal, setShowModal] = useState(false)
  const [page, setPage]           = useState(0)
  const { can }                   = useAuth()
  const { data: accounts = [], isLoading: loadingAccounts } = useAccounts()
  const { data: result, isLoading: loadingTransfers }       = useTransfers({ page, pageSize: PAGE_SIZE })
  const transfers   = result?.data ?? []
  const total       = result?.total ?? 0
  const canTransfer = can('accounting_assistant')

  return (
    <div className="space-y-8">
      <div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
          <h1 className="text-2xl font-semibold tracking-tight">Accounts & Transfers</h1>
          {canTransfer && (
            <Button onClick={() => setShowModal(true)}>
              <Plus className="w-4 h-4 mr-1.5" />New Transfer
            </Button>
          )}
        </div>
        <AccountsTable accounts={accounts} isLoading={loadingAccounts} />
      </div>

      <div>
        <h2 className="text-lg font-semibold mb-4">Transfer History</h2>
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          {loadingTransfers ? (
            <div className="flex justify-center py-10"><Spinner size="md" /></div>
          ) : transfers.length === 0 ? (
            <EmptyState message="No transfers yet." />
          ) : (
            <>
              {/* Mobile cards */}
              <div className="sm:hidden divide-y divide-border">
                {transfers.map((t) => (
                  <div key={t.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium">{formatDate(t.date)}</span>
                      <span className="font-mono font-semibold tabular-nums">{formatCurrency(t.amount, t.currency)}</span>
                    </div>
                    <div className="flex gap-3 text-xs text-muted-foreground">
                      <span>{t.currency}</span>
                      {t.exchange_rate_used && <span>Rate: {Number(t.exchange_rate_used).toLocaleString()}</span>}
                      {t.note && <span className="truncate">{t.note}</span>}
                    </div>
                  </div>
                ))}
              </div>
              {/* Desktop table */}
              <div className="hidden sm:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Currency</TableHead>
                      <TableHead>Rate Used</TableHead>
                      <TableHead>Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transfers.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="font-medium">{formatDate(t.date)}</TableCell>
                        <TableCell className="font-mono tabular-nums">{formatCurrency(t.amount, t.currency)}</TableCell>
                        <TableCell className="text-muted-foreground">{t.currency}</TableCell>
                        <TableCell className="text-muted-foreground font-mono tabular-nums">
                          {t.exchange_rate_used ? Number(t.exchange_rate_used).toLocaleString() : '—'}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{t.note ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </div>

      {showModal && <TransferModal onClose={() => setShowModal(false)} />}
    </div>
  )
}
