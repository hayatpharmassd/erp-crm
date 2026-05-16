import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useCustodySubmissions } from '../core/custody/useCustodySubmissions'
import Badge from '../components/ui/Badge'
import Spinner from '../components/ui/Spinner'
import { formatUSD, formatSSP, formatDate } from '../lib/utils'

export default function DiscrepancyReportPage() {
  const { data: subs = [], isLoading } = useCustodySubmissions('discrepancy')

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Discrepancy Report</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Cash custody submissions where submitted and received amounts differed
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : subs.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">No discrepancies recorded.</div>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="sm:hidden divide-y divide-border">
              {subs.map((s) => {
                const diff = s.amount_usd - s.expected_usd
                return (
                  <div key={s.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-medium">
                        {s.from_profile?.full_name || s.from_profile?.email || '—'}
                      </span>
                      <Badge label="Discrepancy" variant="red" />
                    </div>
                    <p className="text-xs text-muted-foreground mb-1">{formatDate(s.submission_date)}</p>
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground mb-1">
                      <span>Expected: <strong className="font-mono tabular-nums">{formatUSD(s.expected_usd)}</strong></span>
                      <span>Submitted: <strong className="font-mono tabular-nums">{formatUSD(s.amount_usd)}</strong></span>
                      {s.amount_ssp > 0 && <span>SSP: <strong className="font-mono tabular-nums">{formatSSP(s.amount_ssp)}</strong></span>}
                    </div>
                    <span className={cn('text-xs font-mono font-semibold tabular-nums', diff < 0 ? 'text-destructive' : 'text-emerald-600')}>
                      Diff: {diff >= 0 ? '+' : ''}{formatUSD(diff)}
                    </span>
                    {s.discrepancy_note && (
                      <p className="text-xs text-muted-foreground mt-1 truncate">{s.discrepancy_note}</p>
                    )}
                  </div>
                )
              })}
            </div>
            {/* Desktop table */}
            <div className="hidden sm:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Submitted by</TableHead>
                    <TableHead className="text-right">Expected USD</TableHead>
                    <TableHead className="text-right">Submitted USD</TableHead>
                    <TableHead className="text-right">Submitted SSP</TableHead>
                    <TableHead className="text-right">Diff USD</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subs.map((s) => {
                    const diff = s.amount_usd - s.expected_usd
                    return (
                      <TableRow key={s.id}>
                        <TableCell>{formatDate(s.submission_date)}</TableCell>
                        <TableCell>{s.from_profile?.full_name || s.from_profile?.email || '—'}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatUSD(s.expected_usd)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatUSD(s.amount_usd)}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{formatSSP(s.amount_ssp)}</TableCell>
                        <TableCell className={cn('text-right font-mono tabular-nums font-medium', diff < 0 ? 'text-destructive' : 'text-emerald-600')}>
                          {diff >= 0 ? '+' : ''}{formatUSD(diff)}
                        </TableCell>
                        <TableCell><Badge label="Discrepancy" variant="red" /></TableCell>
                        <TableCell className="text-muted-foreground max-w-[200px] truncate">{s.discrepancy_note || '—'}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
