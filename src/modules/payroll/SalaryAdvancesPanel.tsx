import { useState } from 'react'
import { Banknote } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatCurrency, formatDate } from '../../lib/utils'
import Spinner from '../../components/ui/Spinner'
import { useSalaryAdvances } from './useSalaryAdvances'
import RecordSalaryAdvanceModal from './RecordSalaryAdvanceModal'

export default function SalaryAdvancesPanel() {
  const [showNew, setShowNew] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const { data: rows = [], isLoading, error } = useSalaryAdvances(showAll ? 'all' : 'outstanding')

  const outstandingTotal = rows
    .filter((r) => r.status === 'outstanding')
    .reduce((s, r) => s + (r.currency === 'USD' ? r.outstanding_amount : 0), 0)

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground flex gap-2 items-start flex-1">
          <Banknote className="w-5 h-5 shrink-0 text-foreground/70 mt-0.5" />
          <p>
            Record salary paid before payroll. The chosen account balance decreases immediately.
            Outstanding advances are deducted automatically when you run payroll.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={() => setShowAll((v) => !v)}>
            {showAll ? 'Outstanding only' : 'Show all'}
          </Button>
          <Button size="sm" onClick={() => setShowNew(true)}>
            New advance
          </Button>
        </div>
      </div>

      {!showAll && (
        <p className="text-sm text-muted-foreground">
          Total outstanding to recover (USD):{' '}
          <strong className="font-mono text-foreground">{formatCurrency(outstandingTotal, 'USD')}</strong>
        </p>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner size="md" />
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{String(error)}</p>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 border-b border-border">
              <tr className="text-left">
                <th className="p-3 font-medium">Date</th>
                <th className="p-3 font-medium">Employee</th>
                <th className="p-3 font-medium">Paid from</th>
                <th className="p-3 font-medium text-right">Amount</th>
                <th className="p-3 font-medium text-right">Outstanding</th>
                <th className="p-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 whitespace-nowrap">{formatDate(r.advance_date)}</td>
                  <td className="p-3 font-medium">{r.employees?.full_name ?? '—'}</td>
                  <td className="p-3 text-muted-foreground">{r.accounts?.name ?? '—'}</td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatCurrency(r.amount, r.currency)}
                  </td>
                  <td className="p-3 text-right font-mono tabular-nums">
                    {formatCurrency(r.outstanding_amount, r.currency)}
                  </td>
                  <td className="p-3 capitalize text-muted-foreground">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p className="p-6 text-center text-sm text-muted-foreground">No salary advances recorded.</p>
          )}
        </div>
      )}

      {showNew && <RecordSalaryAdvanceModal onClose={() => setShowNew(false)} />}
    </div>
  )
}
