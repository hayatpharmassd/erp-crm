import { useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCashbookEntries, type LedgerType } from './useCashbookEntries'
import NewCashbookEntryModal from './NewCashbookEntryModal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import Pagination from '../../components/ui/Pagination'
import Spinner from '../../components/ui/Spinner'
import EmptyState from '../../components/ui/EmptyState'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { formatDate, cn } from '../../lib/utils'
import type { CashbookEntry } from '../../types'

const TABS: { key: LedgerType; label: string }[] = [
  { key: 'cash_usd', label: 'Cash USD' },
  { key: 'cash_ssp', label: 'Cash SSP' },
  { key: 'due_usd',  label: 'Due Collections USD' },
  { key: 'due_ssp',  label: 'Due Collections SSP' },
]

const PAGE_SIZE = 25

function fmt(n: number) {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

interface LedgerTableProps {
  rows: CashbookEntry[]
  isSSP: boolean
  canReverse: boolean
  onReverse: (entry: CashbookEntry) => void
  onDelete?: (entry: CashbookEntry) => void
}

function LedgerTable({ rows, isSSP, canReverse, onReverse, onDelete }: LedgerTableProps) {
  if (!rows.length) return <EmptyState message="No entries yet." />

  return (
    <>
      {/* Mobile cards */}
      <div className="sm:hidden space-y-2">
        {rows.map((r) => (
          <div key={r.id} className={cn('rounded-lg border border-border bg-card p-3 text-sm', r.corrected && 'opacity-50')}>
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium">{formatDate(r.date)}</span>
              <span className={cn('text-xs px-1.5 py-0.5 rounded font-mono tabular-nums', r.balance >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>
                {fmt(r.balance)}
              </span>
            </div>
            <p className="text-muted-foreground mb-1 truncate">{r.description}</p>
            <div className="flex gap-3 text-xs items-center">
              {r.amount_in > 0 && <span className="text-emerald-600 font-mono tabular-nums">+{fmt(r.amount_in)}</span>}
              {r.amount_out > 0 && <span className="text-destructive font-mono tabular-nums">−{fmt(r.amount_out)}</span>}
              {isSSP && r.usd_equivalent != null && <span className="text-muted-foreground">≈ ${r.usd_equivalent.toFixed(2)}</span>}
              {canReverse && !r.corrected && (
                <Button variant="ghost" size="sm" className="h-6 text-xs text-amber-600 ml-auto p-1" onClick={() => onReverse(r)}>Reverse</Button>
              )}
              {onDelete && !r.corrected && (
                <Button variant="ghost" size="sm" className="h-6 text-xs text-destructive p-1" onClick={() => onDelete(r)}>Delete</Button>
              )}
            </div>
            {r.corrected && <span className="text-xs text-muted-foreground italic">corrected</span>}
          </div>
        ))}
      </div>

      {/* Desktop table */}
      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right font-semibold">Balance</TableHead>
              {isSSP && <TableHead className="text-right">USD Equiv.</TableHead>}
              {(canReverse || onDelete) && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} className={r.corrected ? 'opacity-40' : ''}>
                <TableCell className="text-muted-foreground whitespace-nowrap">{formatDate(r.date)}</TableCell>
                <TableCell className="max-w-xs">
                  {r.description}
                  {r.corrected && <span className="ml-1 text-xs text-muted-foreground italic">(corrected)</span>}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground capitalize">{r.source ?? 'manual'}</TableCell>
                <TableCell className={cn('text-right font-mono tabular-nums', r.amount_in > 0 ? 'text-emerald-600' : 'text-muted-foreground/30')}>
                  {r.amount_in > 0 ? fmt(r.amount_in) : '—'}
                </TableCell>
                <TableCell className={cn('text-right font-mono tabular-nums', r.amount_out > 0 ? 'text-destructive' : 'text-muted-foreground/30')}>
                  {r.amount_out > 0 ? fmt(r.amount_out) : '—'}
                </TableCell>
                <TableCell className={cn('text-right font-mono tabular-nums font-semibold', r.balance >= 0 ? '' : 'text-destructive')}>
                  {fmt(r.balance)}
                </TableCell>
                {isSSP && (
                  <TableCell className="text-right font-mono tabular-nums text-muted-foreground text-xs">
                    {r.usd_equivalent != null ? `$${r.usd_equivalent.toFixed(2)}` : '—'}
                  </TableCell>
                )}
                {(canReverse || onDelete) && (
                  <TableCell>
                    {!r.corrected && (
                      <div className="flex gap-1">
                        {canReverse && <Button variant="ghost" size="sm" className="h-7 text-xs text-amber-600 hover:text-amber-700" onClick={() => onReverse(r)}>Reverse</Button>}
                        {onDelete && <Button variant="ghost" size="sm" className="h-7 text-xs text-destructive hover:text-destructive" onClick={() => onDelete(r)}>Delete</Button>}
                      </div>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {rows.length > 0 && (
          <div className="border-t border-border bg-muted/30 px-4 py-2 flex gap-8 text-xs font-medium">
            <span className="text-muted-foreground">Totals</span>
            <span className="text-emerald-600 font-mono tabular-nums">{fmt(rows.reduce((s, r) => s + r.amount_in, 0))}</span>
            <span className="text-destructive font-mono tabular-nums">{fmt(rows.reduce((s, r) => s + r.amount_out, 0))}</span>
            <span className="font-mono tabular-nums ml-auto">{fmt(rows[rows.length - 1]?.balance ?? 0)}</span>
          </div>
        )}
      </div>
    </>
  )
}

function LedgerTab({ ledgerType }: { ledgerType: LedgerType }) {
  const [showModal, setShowModal]     = useState(false)
  const [page, setPage]               = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]           = useState('')
  const [reversing, setReversing]     = useState<CashbookEntry | null>(null)
  const [deleting, setDeleting]       = useState<CashbookEntry | null>(null)
  const { can, role, user }           = useAuth()

  const canReverse = role === 'accounting_assistant' || role === 'accountant' || role === 'admin'
  const isAdmin    = role === 'admin'
  const canWrite   = can('cashier')

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(0) }, 300)
    return () => clearTimeout(t)
  }, [searchInput])

  useEffect(() => {
    const handler = () => { const el = document.querySelector<HTMLInputElement>('[data-search]'); el?.focus() }
    document.addEventListener('app:shortcut:search', handler)
    return () => document.removeEventListener('app:shortcut:search', handler)
  }, [])

  useEffect(() => {
    const handler = () => { if (canWrite) setShowModal(true) }
    document.addEventListener('app:shortcut:new', handler)
    return () => document.removeEventListener('app:shortcut:new', handler)
  }, [canWrite])

  const { data: result, isLoading, isError, error } = useCashbookEntries({ ledgerType, page, pageSize: PAGE_SIZE, search })
  const rows  = result?.data ?? []
  const total = result?.total ?? 0
  const isSSP = ledgerType === 'cash_ssp' || ledgerType === 'due_ssp'

  const deleteMutation = useMutation({
    mutationFn: async (entry: CashbookEntry) => {
      const { data, error } = await supabase.from('cashbook_entries').update({ deleted_at: new Date().toISOString(), deleted_by: user?.id }).eq('id', entry.id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger(ledgerType) })
      setDeleting(null)
      toast.success('Entry removed.')
    },
  })

  const reverseMutation = useMutation({
    mutationFn: async (entry: CashbookEntry) => {
      const { data, error } = await supabase.rpc('perform_correction', {
        p_original_id: entry.id, p_corrected_amount_in: entry.amount_out, p_corrected_amount_out: entry.amount_in,
        p_corrected_description: `Reversal: ${entry.description}`, p_correction_reason: `Reversal of entry ${entry.id}`,
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger(ledgerType) })
      setReversing(null)
      toast.success('Correction posted.')
    },
  })

  return (
    <div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between mb-4">
        <Input data-search type="search" placeholder="Search description… (/)" value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)} className="w-full sm:w-64" />
        {canWrite && (
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus className="w-4 h-4 mr-1.5" />New Entry
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : isError ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Failed to load entries: {(error as Error)?.message ?? 'Unknown error. Check your connection and permissions.'}
        </div>
      ) : (
        <LedgerTable rows={rows} isSSP={isSSP} canReverse={canReverse} onReverse={setReversing} onDelete={isAdmin ? setDeleting : undefined} />
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      {showModal && <NewCashbookEntryModal ledgerType={ledgerType} onClose={() => setShowModal(false)} />}

      {deleting && (
        <ConfirmModal title="Delete Entry" confirmLabel="Delete" variant="danger"
          isPending={deleteMutation.isPending} error={deleteMutation.error?.message}
          onConfirm={() => deleteMutation.mutate(deleting)} onCancel={() => setDeleting(null)}>
          Delete this entry? It will be soft-deleted and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {reversing && (
        <ConfirmModal title="Reverse Entry" confirmLabel="Reverse" variant="warning"
          isPending={reverseMutation.isPending}
          onConfirm={() => reverseMutation.mutate(reversing)} onCancel={() => setReversing(null)}>
          <div className="rounded-lg bg-muted/50 p-3 space-y-1 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">Date:</span><span>{formatDate(reversing.date)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Description:</span><span className="truncate ml-2 max-w-[180px]">{reversing.description}</span></div>
            {reversing.amount_in > 0 && <div className="flex justify-between"><span className="text-muted-foreground">In:</span><span className="text-emerald-600 font-mono">{fmt(reversing.amount_in)}</span></div>}
            {reversing.amount_out > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Out:</span><span className="text-destructive font-mono">{fmt(reversing.amount_out)}</span></div>}
            <p className="text-amber-600 mt-1">A new offsetting entry will be created and the original marked as corrected.</p>
          </div>
        </ConfirmModal>
      )}
    </div>
  )
}

export default function CashbookPage() {
  const [activeTab, setActiveTab] = useState<LedgerType>('cash_usd')

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Cashbook</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Running ledger for daily cash movements</p>
      </div>

      <div className="mb-6 border-b border-border overflow-x-auto">
        <div className="flex gap-0 min-w-max">
          {TABS.map((tab) => (
            <button key={tab.key} onClick={() => setActiveTab(tab.key)}
              className={cn('px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors',
                activeTab === tab.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <LedgerTab key={activeTab} ledgerType={activeTab} />
    </div>
  )
}
