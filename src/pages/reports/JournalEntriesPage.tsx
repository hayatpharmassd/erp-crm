import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { supabase } from '../../lib/supabase'
import { formatDate, currentMonthLabel } from '../../lib/utils'
import { auditExportCsv } from '../../lib/audit'
import Spinner from '../../components/ui/Spinner'

interface JournalLineRow {
  id: string
  journal_entry_id: string
  account_id: string
  debit: number
  credit: number
  currency: string | null
  description: string | null
  journal_entries: {
    id: string
    transaction_date: string
    description: string
    source_type: string
    source_id: string | null
  } | null
  accounts: { name: string } | null
}

const SOURCE_LABELS: Record<string, string> = {
  expense:      'Expense',
  collection:   'Collection',
  payroll:      'Payroll',
  transfer:     'Transfer',
  custody:      'Custody',
  ssp_exchange: 'SSP Exchange',
  correction:   'Correction',
  invoice:      'Invoice',
  manual:       'Manual',
}

const ALL_SOURCES = Object.keys(SOURCE_LABELS)

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function fmt(n: number) {
  if (n === 0) return '—'
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function JournalEntriesPage() {
  const [fromDate, setFromDate] = useState(() => `${currentMonthLabel()}-01`)
  const [toDate,   setToDate]   = useState(() => new Date().toISOString().split('T')[0])
  const [source,   setSource]   = useState('')

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['journal_lines', fromDate, toDate, source],
    queryFn: async (): Promise<JournalLineRow[]> => {
      let q = supabase
        .from('journal_lines')
        .select(`
          id, journal_entry_id, account_id, debit, credit, currency, description,
          journal_entries ( id, transaction_date, description, source_type, source_id ),
          accounts ( name )
        `)
        .gte('journal_entries.transaction_date', fromDate)
        .lte('journal_entries.transaction_date', toDate)
        .order('journal_entries(transaction_date)', { ascending: false })

      if (source) q = q.eq('journal_entries.source_type', source)

      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as unknown as JournalLineRow[]
    },
  })

  const filtered = source
    ? rows.filter((r) => r.journal_entries?.source_type === source)
    : rows

  const totalDebits  = filtered.reduce((s, r) => s + (r.debit  ?? 0), 0)
  const totalCredits = filtered.reduce((s, r) => s + (r.credit ?? 0), 0)

  function handleExport() {
    auditExportCsv({
      filename: `journal-entries-${fromDate}-to-${toDate}.csv`,
      tableName: 'journal_lines',
      module: 'FIN',
      resourceLabel: 'Journal entries export',
      recordIds: filtered.map((r) => r.id),
      headers: ['Date', 'Description', 'Account', 'Source', 'Debit', 'Credit', 'Currency'],
      rows: filtered.map((r) => [
        r.journal_entries?.transaction_date ?? '',
        r.journal_entries?.description ?? '',
        r.accounts?.name ?? r.account_id,
        SOURCE_LABELS[r.journal_entries?.source_type ?? ''] ?? r.journal_entries?.source_type ?? '',
        r.debit  ?? 0,
        r.credit ?? 0,
        r.currency ?? 'USD',
      ]),
    })
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:mb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Journal Entries</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Double-entry ledger lines</p>
        </div>
        <div className="flex gap-2 print:hidden">
          <Button variant="outline" size="sm" onClick={handleExport} disabled={!filtered.length}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="w-4 h-4 mr-1.5" />Print
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="mb-6 flex flex-wrap gap-3 items-end print:hidden">
        <div className="space-y-1.5">
          <Label>From</Label>
          <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-auto" />
        </div>
        <div className="space-y-1.5">
          <Label>To</Label>
          <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-auto" />
        </div>
        <div className="space-y-1.5">
          <Label>Source</Label>
          <select value={source} onChange={(e) => setSource(e.target.value)} className={selectCls}>
            <option value="">All sources</option>
            {ALL_SOURCES.map((s) => (
              <option key={s} value={s}>{SOURCE_LABELS[s]}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-6">
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 p-4">
          <p className="text-[10px] font-semibold text-emerald-600 uppercase tracking-widest mb-1">Total Debits</p>
          <p className="text-xl font-bold text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
            {totalDebits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
          <p className="text-[10px] font-semibold text-primary uppercase tracking-widest mb-1">Total Credits</p>
          <p className="text-xl font-bold text-primary font-mono tabular-nums">
            {totalCredits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-1">Lines</p>
          <p className="text-xl font-bold">{filtered.length.toLocaleString()}</p>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10"><Spinner size="md" /></div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">No journal entries for this period.</div>
      ) : (
        <>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead>CCY</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-muted-foreground whitespace-nowrap">
                      {r.journal_entries?.transaction_date ? formatDate(r.journal_entries.transaction_date) : '—'}
                    </TableCell>
                    <TableCell className="max-w-xs truncate">
                      {r.description ?? r.journal_entries?.description ?? '—'}
                    </TableCell>
                    <TableCell className="font-medium">
                      {r.accounts?.name ?? r.account_id}
                    </TableCell>
                    <TableCell>
                      <span className="rounded px-1.5 py-0.5 text-xs bg-muted text-muted-foreground">
                        {SOURCE_LABELS[r.journal_entries?.source_type ?? ''] ?? r.journal_entries?.source_type ?? '—'}
                      </span>
                    </TableCell>
                    <TableCell className={cn('text-right font-mono tabular-nums', r.debit > 0 ? 'text-emerald-600' : 'text-muted-foreground/40')}>
                      {fmt(r.debit ?? 0)}
                    </TableCell>
                    <TableCell className={cn('text-right font-mono tabular-nums', r.credit > 0 ? 'text-primary' : 'text-muted-foreground/40')}>
                      {fmt(r.credit ?? 0)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.currency ?? 'USD'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="border-t-2 border-border bg-muted/30 px-4 py-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-muted-foreground">Totals</span>
              <div className="flex items-center gap-8">
                <span className="font-mono tabular-nums text-sm font-semibold text-emerald-600">
                  {totalDebits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="font-mono tabular-nums text-sm font-semibold text-primary">
                  {totalCredits.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
