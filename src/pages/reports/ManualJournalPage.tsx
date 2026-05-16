import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus, X, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, formatDate, formatCurrency, clientRandomUUID } from '@/lib/utils'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { useAccounts } from '../../core/accounts/useAccounts'
import { withAudit } from '../../lib/audit'
import Spinner from '../../components/ui/Spinner'
import type { Account } from '../../types'
import type { Json } from '../../types/database'

interface JournalLine {
  account_id: string
  description: string
  debit: string
  credit: string
  currency: 'USD' | 'SSP'
}

const emptyLine = (): JournalLine => ({
  account_id: '',
  description: '',
  debit: '',
  credit: '',
  currency: 'USD',
})

interface JournalEntry {
  id: string
  transaction_date: string
  source_type: string
  memo: string | null
  period_month: string | null
  created_at: string
  created_by: string | null
  journal_lines: Array<{
    id: string
    account_id: string
    description: string | null
    debit: number
    credit: number
    currency: string
    accounts: { name: string; code: string } | null
  }>
}

function useManualJournals() {
  return useQuery({
    queryKey: ['manual_journals'],
    queryFn: async (): Promise<JournalEntry[]> => {
      const { data, error } = await supabase
        .from('journal_entries')
        .select(`
          id, transaction_date, source_type, memo, period_month, created_at, created_by,
          journal_lines (
            id, account_id, description, debit, credit, currency,
            accounts ( name, code )
          )
        `)
        .in('source_type', ['manual_journal', 'opening_balance', 'adjustment'])
        .order('transaction_date', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as JournalEntry[]
    },
  })
}

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

export default function ManualJournalPage() {
  const { data: accounts = [] } = useAccounts()
  const { data: journals = [], isLoading } = useManualJournals()

  const [date, setDate]             = useState(new Date().toISOString().slice(0, 10))
  const [periodMonth, setPeriod]    = useState(new Date().toISOString().slice(0, 7))
  const [sourceType, setSourceType] = useState<'manual_journal' | 'opening_balance' | 'adjustment'>('manual_journal')
  const [memo, setMemo]             = useState('')
  const [lines, setLines]           = useState<JournalLine[]>([emptyLine(), emptyLine()])
  const [formError, setFormError]   = useState<string | null>(null)
  const [expanded, setExpanded]     = useState<string | null>(null)

  const totalDebits  = lines.reduce((s, l) => s + (parseFloat(l.debit)  || 0), 0)
  const totalCredits = lines.reduce((s, l) => s + (parseFloat(l.credit) || 0), 0)
  const isBalanced   = Math.abs(totalDebits - totalCredits) <= 0.01 && totalDebits > 0

  const postMutation = useMutation({
    mutationFn: async () => {
      const validLines = lines.filter((l) => l.account_id && (parseFloat(l.debit) > 0 || parseFloat(l.credit) > 0))
      if (validLines.length < 2) throw new Error('At least 2 lines with amounts are required.')
      if (!isBalanced) throw new Error(`Journal does not balance. Debits: ${totalDebits.toFixed(2)}, Credits: ${totalCredits.toFixed(2)}`)

      const pendingId = clientRandomUUID()
      await withAudit(
        {
          action: 'INSERT',
          module: 'FIN',
          tableName: 'journal_entries',
          recordId: pendingId,
          resourceLabel: `Manual journal ${date}`,
          loadBefore: async () => ({
            date,
            period_month: periodMonth,
            source_type: sourceType,
            memo: memo.trim() || null,
            total_debits: totalDebits,
            total_credits: totalCredits,
            lines: validLines,
          }),
        },
        async () => {
          const { error } = await supabase.rpc('post_manual_journal', {
            p_date:         date,
            p_period_month: periodMonth,
            p_source_type:  sourceType,
            p_memo:         memo.trim() || null,
            p_lines:        validLines.map((l) => ({
              account_id:  l.account_id,
              description: l.description || null,
              debit:       parseFloat(l.debit)  || 0,
              credit:      parseFloat(l.credit) || 0,
              currency:    l.currency,
            })) as Json,
          })
          if (error) throw error
          return { journal_correlation_id: pendingId, date, source_type: sourceType }
        },
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['manual_journals'] })
      setMemo('')
      setLines([emptyLine(), emptyLine()])
      setFormError(null)
      toast.success('Journal entry posted.')
    },
    onError: (e: unknown) => {
      setFormError(e instanceof Error ? e.message : String(e))
    },
  })

  function updateLine(idx: number, patch: Partial<JournalLine>) {
    setLines((prev) => prev.map((l, i) => i === idx ? { ...l, ...patch } : l))
  }

  function addLine() {
    setLines((prev) => [...prev, emptyLine()])
  }

  function removeLine(idx: number) {
    if (lines.length <= 2) return
    setLines((prev) => prev.filter((_, i) => i !== idx))
  }

  const groupedAccounts = accounts.reduce<Record<string, Account[]>>((acc, a: Account) => {
    const g = a.type ?? 'other'
    if (!acc[g]) acc[g] = []
    acc[g].push(a)
    return acc
  }, {})

  return (
    <div className="max-w-5xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Manual Journal Entry</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Post manual adjustments, opening balances, or corrections</p>
      </div>

      {/* Entry Form */}
      <div className="rounded-xl border border-border bg-card p-5 mb-8">
        <h2 className="text-sm font-semibold mb-4">New Journal Entry</h2>

        {/* Header fields */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-5">
          <div className="space-y-1.5">
            <Label>Date</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Period Month</Label>
            <Input type="month" value={periodMonth} onChange={(e) => setPeriod(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Type</Label>
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value as typeof sourceType)}
              className={selectCls + ' w-full'}
            >
              <option value="manual_journal">Manual Journal</option>
              <option value="opening_balance">Opening Balance</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label>Memo / Description</Label>
            <Input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="Brief description…"
            />
          </div>
        </div>

        {/* Lines table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="pb-2 pr-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest min-w-[180px]">Account</th>
                <th className="pb-2 pr-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest min-w-[140px]">Description</th>
                <th className="pb-2 pr-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest min-w-[80px]">Currency</th>
                <th className="pb-2 pr-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest min-w-[110px] text-right">Debit</th>
                <th className="pb-2 pr-3 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest min-w-[110px] text-right">Credit</th>
                <th className="pb-2 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((line, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-3">
                    <select
                      value={line.account_id}
                      onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                      className={selectCls + ' w-full'}
                    >
                      <option value="">Select account…</option>
                      {Object.entries(groupedAccounts).map(([type, accs]) => (
                        <optgroup key={type} label={type.charAt(0).toUpperCase() + type.slice(1)}>
                          {accs.map((a: Account) => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-3">
                    <Input
                      type="text"
                      value={line.description}
                      onChange={(e) => updateLine(idx, { description: e.target.value })}
                      placeholder="Note…"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <select
                      value={line.currency}
                      onChange={(e) => updateLine(idx, { currency: e.target.value as 'USD' | 'SSP' })}
                      className={selectCls + ' w-full'}
                    >
                      <option value="USD">USD</option>
                      <option value="SSP">SSP</option>
                    </select>
                  </td>
                  <td className="py-2 pr-3">
                    <Input
                      type="number"
                      value={line.debit}
                      onChange={(e) => updateLine(idx, { debit: e.target.value, credit: '' })}
                      placeholder="0.00"
                      min="0"
                      step="0.01"
                      className="text-right font-mono"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <Input
                      type="number"
                      value={line.credit}
                      onChange={(e) => updateLine(idx, { credit: e.target.value, debit: '' })}
                      placeholder="0.00"
                      min="0"
                      step="0.01"
                      className="text-right font-mono"
                    />
                  </td>
                  <td className="py-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeLine(idx)}
                      disabled={lines.length <= 2}
                      className="h-7 w-7 text-muted-foreground hover:text-destructive disabled:opacity-30"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer row */}
        <div className="border-t border-border mt-1 pt-2 flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={addLine} className="text-primary">
            <Plus className="w-4 h-4 mr-1" />Add line
          </Button>
          <div className="flex items-center gap-8 pr-10">
            <span className="font-mono tabular-nums text-sm font-semibold">{totalDebits.toFixed(2)}</span>
            <span className="font-mono tabular-nums text-sm font-semibold">{totalCredits.toFixed(2)}</span>
          </div>
        </div>

        {/* Balance indicator */}
        {(totalDebits !== 0 || totalCredits !== 0) && (
          <div className={cn('mt-3 text-sm font-medium', isBalanced ? 'text-emerald-600' : 'text-destructive')}>
            {isBalanced ? 'Balanced' : `Difference: ${Math.abs(totalDebits - totalCredits).toFixed(2)}`}
          </div>
        )}

        {formError && (
          <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {formError}
          </div>
        )}

        {postMutation.isSuccess && (
          <div className="mt-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">
            Journal entry posted successfully.
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <Button
            onClick={() => { setFormError(null); postMutation.mutate() }}
            disabled={postMutation.isPending || !isBalanced}
          >
            {postMutation.isPending ? 'Posting…' : 'Post Journal Entry'}
          </Button>
        </div>
      </div>

      {/* History */}
      <div>
        <h2 className="text-sm font-semibold mb-3">
          Journal History ({journals.length})
        </h2>

        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : journals.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">No manual journals posted yet.</p>
        ) : (
          <div className="rounded-xl border border-border bg-card divide-y divide-border">
            {journals.map((j) => {
              const isExp  = expanded === j.id
              const totalDr = j.journal_lines.reduce((s, l) => s + l.debit, 0)
              const totalCr = j.journal_lines.reduce((s, l) => s + l.credit, 0)
              return (
                <div key={j.id}>
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-muted/40 transition-colors"
                    onClick={() => setExpanded(isExp ? null : j.id)}
                  >
                    <ChevronRight className={cn('w-4 h-4 text-muted-foreground shrink-0 transition-transform', isExp && 'rotate-90')} />
                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-[auto_1fr_auto_auto_auto] gap-2 sm:gap-4 items-center">
                      <span className="text-sm font-medium">{formatDate(j.transaction_date)}</span>
                      <span className="text-sm text-muted-foreground truncate">{j.memo ?? '—'}</span>
                      <span className="text-xs text-muted-foreground capitalize">{j.source_type.replace('_', ' ')}</span>
                      <span className="text-xs text-muted-foreground">{j.period_month ?? ''}</span>
                      <span className="text-xs font-mono tabular-nums">Dr {totalDr.toFixed(2)}</span>
                    </div>
                  </div>
                  {isExp && (
                    <div className="bg-muted/30 px-8 py-3 border-t border-border">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">
                            <th className="pb-1 text-left pr-4">Account</th>
                            <th className="pb-1 text-left pr-4">Description</th>
                            <th className="pb-1 text-right pr-4">Debit</th>
                            <th className="pb-1 text-right">Credit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {j.journal_lines.map((l) => (
                            <tr key={l.id}>
                              <td className="py-1.5 pr-4 font-medium">
                                {l.accounts?.code ? `${l.accounts.code} ` : ''}{l.accounts?.name ?? l.account_id.slice(0, 8)}
                              </td>
                              <td className="py-1.5 pr-4 text-muted-foreground">{l.description ?? '—'}</td>
                              <td className="py-1.5 pr-4 text-right font-mono tabular-nums text-emerald-600">
                                {l.debit > 0 ? formatCurrency(l.debit, l.currency) : '—'}
                              </td>
                              <td className="py-1.5 text-right font-mono tabular-nums text-destructive">
                                {l.credit > 0 ? formatCurrency(l.credit, l.currency) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-border font-semibold">
                            <td colSpan={2} className="pt-1 text-muted-foreground">Totals</td>
                            <td className="pt-1 text-right font-mono tabular-nums text-emerald-600">{totalDr.toFixed(2)}</td>
                            <td className="pt-1 text-right font-mono tabular-nums text-destructive">{totalCr.toFixed(2)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
