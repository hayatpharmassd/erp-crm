import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { usePettyCashFloats, useIssuePettyCash, useSettlePettyCash, type PettyCashFloatRow } from './usePettyCashFloats'
import Badge, { type BadgeVariant } from '../../components/ui/Badge'
import EmptyState from '../../components/ui/EmptyState'
import { formatDate, formatCurrency, todayISO } from '../../lib/utils'

function statusVariant(s: string): BadgeVariant {
  if (s === 'settled') return 'green'
  if (s === 'outstanding') return 'red'
  return 'amber'
}

interface Profile { id: string; full_name: string; app_role: string }

export default function PettyCashTab() {
  const { data: floats = [], isLoading } = usePettyCashFloats()
  const issueMutation   = useIssuePettyCash()
  const settleMutation  = useSettlePettyCash()

  const { data: profiles = [] } = useQuery({
    queryKey: ['profiles_list_petty'],
    queryFn: async () => {
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, app_role')
        .eq('status', 'active')
        .order('full_name')
      return (data ?? []) as Profile[]
    },
  })

  // Issue form state
  const [issuedTo, setIssuedTo]     = useState('')
  const [issueAmt, setIssueAmt]     = useState('')
  const [issueCurr, setIssueCurr]   = useState<'USD' | 'SSP'>('USD')
  const [issuePurpose, setIssuePurpose] = useState('')
  const [issueDate, setIssueDate]   = useState(todayISO())
  const [showIssueForm, setShowIssueForm] = useState(false)

  // Settle state
  const [settlingId, setSettlingId] = useState<string | null>(null)
  const [returnAmt, setReturnAmt]   = useState('')
  const [spentAmt, setSpentAmt]     = useState('')
  const [returnDate, setReturnDate] = useState(todayISO())
  const [settleNotes, setSettleNotes] = useState('')

  function submitIssue() {
    if (!issuedTo || !parseFloat(issueAmt)) return
    issueMutation.mutate({
      issued_to: issuedTo,
      amount: parseFloat(issueAmt),
      currency: issueCurr,
      purpose: issuePurpose || undefined,
      date_issued: issueDate,
    }, {
      onSuccess: () => {
        setShowIssueForm(false)
        setIssuedTo(''); setIssueAmt(''); setIssuePurpose(''); setIssueDate(todayISO())
      }
    })
  }

  function submitSettle(float: typeof floats[0]) {
    const returned = parseFloat(returnAmt) || 0
    const spent    = parseFloat(spentAmt) || float.amount - returned
    settleMutation.mutate({
      id: float.id,
      amount_returned: returned,
      amount_spent: spent,
      date_returned: returnDate,
      notes: settleNotes || undefined,
      currency: float.currency,
    }, {
      onSuccess: () => {
        setSettlingId(null)
        setReturnAmt(''); setSpentAmt(''); setSettleNotes(''); setReturnDate(todayISO())
      }
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-700">Petty Cash Floats</h2>
        <button
          onClick={() => setShowIssueForm((v) => !v)}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700"
        >
          + Issue Float
        </button>
      </div>

      {showIssueForm && (
        <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 space-y-3">
          <p className="text-sm font-medium text-blue-800">Issue Petty Cash Float</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Issued To</label>
              <select value={issuedTo} onChange={(e) => setIssuedTo(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500">
                <option value="">— Select person —</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name} ({p.app_role.replace(/_/g, ' ')})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Date</label>
              <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Amount</label>
              <input type="number" step="0.01" min="0" placeholder="0.00" value={issueAmt} onChange={(e) => setIssueAmt(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Currency</label>
              <select value={issueCurr} onChange={(e) => setIssueCurr(e.target.value as 'USD' | 'SSP')}
                className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500">
                <option value="USD">USD</option>
                <option value="SSP">SSP</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Purpose</label>
            <input type="text" value={issuePurpose} onChange={(e) => setIssuePurpose(e.target.value)} placeholder="Brief description"
              className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setShowIssueForm(false)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50">Cancel</button>
            <button onClick={submitIssue} disabled={issueMutation.isPending} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700 disabled:opacity-60">
              {issueMutation.isPending ? 'Issuing…' : 'Issue Float'}
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="py-8 text-center text-sm text-gray-400">Loading…</div>
      ) : floats.length === 0 ? (
        <EmptyState message="No petty cash floats yet." />
      ) : (
        <div className="space-y-2">
          {floats.map((f: PettyCashFloatRow) => (
            <div key={f.id} className="rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-gray-900 text-sm">
                      {f.issued_to_profile?.full_name ?? f.issued_to ?? '—'}
                    </span>
                    <Badge label={f.status} variant={statusVariant(f.status)} />
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">{f.purpose ?? '—'} · {formatDate(f.date_issued)}</p>
                  <p className="text-sm font-mono font-semibold text-blue-700 mt-1">{formatCurrency(f.amount, f.currency)}</p>
                  {f.status !== 'open' && (
                    <div className="mt-1 text-xs text-gray-500 space-x-3">
                      <span>Spent: {formatCurrency(f.amount_spent, f.currency)}</span>
                      <span>Returned: {formatCurrency(f.amount_returned, f.currency)}</span>
                      {f.date_returned && <span>Returned on: {formatDate(f.date_returned)}</span>}
                    </div>
                  )}
                </div>
                {f.status === 'open' && (
                  <button
                    onClick={() => setSettlingId(settlingId === f.id ? null : f.id)}
                    className="shrink-0 rounded-md border border-green-200 bg-green-50 px-2 py-1 text-xs text-green-700 hover:bg-green-100"
                  >
                    Settle
                  </button>
                )}
              </div>

              {settlingId === f.id && (
                <div className="mt-4 border-t border-gray-100 pt-3 space-y-3">
                  <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Settlement</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Amount Returned ({f.currency})</label>
                      <input type="number" step="0.01" min="0" placeholder="0.00" value={returnAmt} onChange={(e) => setReturnAmt(e.target.value)}
                        className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Amount Spent ({f.currency})</label>
                      <input type="number" step="0.01" min="0" placeholder="0.00" value={spentAmt} onChange={(e) => setSpentAmt(e.target.value)}
                        className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Return Date</label>
                      <input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)}
                        className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">Notes</label>
                      <input type="text" value={settleNotes} onChange={(e) => setSettleNotes(e.target.value)} placeholder="Optional"
                        className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm focus:outline-none focus:border-blue-500" />
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setSettlingId(null)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50">Cancel</button>
                    <button onClick={() => submitSettle(f)} disabled={settleMutation.isPending} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs text-white hover:bg-green-700 disabled:opacity-60">
                      {settleMutation.isPending ? 'Saving…' : 'Record Settlement'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
