import { useQuery } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import { supabase } from '../lib/supabase'
import { queryKeys } from '../lib/queryKeys'
import { formatDate, formatDateTime } from '../lib/utils'
import Spinner from '../components/ui/Spinner'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import type { ForexRate } from '../types'

export default function ForexPage() {
  const { data: rates = [], isLoading } = useQuery({
    queryKey: queryKeys.forex.all(),
    queryFn: async (): Promise<ForexRate[]> => {
      const { data, error } = await supabase
        .from('forex_rates')
        .select('*')
        .order('effective_date', { ascending: false })
        .limit(60)
      if (error) throw error
      return data ?? []
    },
  })

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Forex Rates</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Set the daily rate using the widget in the top bar</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : rates.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">No rates recorded yet.</div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="sm:hidden divide-y divide-border">
              {rates.map((r, i) => (
                <div key={r.id} className={cn('px-4 py-3 text-sm', i === 0 && 'bg-primary/5')}>
                  <div className="flex items-center justify-between">
                    <span className={cn('font-medium', i === 0 && 'text-primary')}>{formatDate(r.effective_date)}</span>
                    <span className="font-mono font-semibold tabular-nums">{Number(r.rate).toLocaleString()} SSP/USD</span>
                  </div>
                  {r.source_note && <p className="text-xs text-muted-foreground mt-0.5">{r.source_note}</p>}
                  <p className="text-xs text-muted-foreground mt-0.5">{formatDateTime(r.created_at)}</p>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Effective Date</TableHead>
                    <TableHead className="text-right">Rate (SSP per USD)</TableHead>
                    <TableHead>Source Note</TableHead>
                    <TableHead>Recorded At</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rates.map((r, i) => (
                    <TableRow key={r.id} className={cn(i === 0 && 'font-semibold bg-primary/5')}>
                      <TableCell>{formatDate(r.effective_date)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{Number(r.rate).toLocaleString()}</TableCell>
                      <TableCell className="text-muted-foreground">{r.source_note ?? '—'}</TableCell>
                      <TableCell className="text-muted-foreground text-xs">{formatDateTime(r.created_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
