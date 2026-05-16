import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { supabase } from '../../lib/supabase'
import Pagination from '../../components/ui/Pagination'
import Spinner from '../../components/ui/Spinner'
import { formatDate } from '../../lib/utils'
import { auditExportCsv } from '../../lib/audit'

const PAGE_SIZE = 50

interface AuditEntry {
  id: string
  table_name: string
  record_id: string
  action: 'INSERT' | 'UPDATE' | 'DELETE' | 'READ' | 'EXPORT' | 'LOGIN' | 'LOGOUT'
  old_data: Record<string, unknown> | null
  new_data: Record<string, unknown> | null
  payload_before: Record<string, unknown> | null
  payload_after: Record<string, unknown> | null
  field_changes: unknown[] | null
  performed_by: string | null
  performed_at: string | null
  ip_address: string | null
  module: string | null
  severity_level: string | null
  request_correlation_id: string | null
  log_hash: string | null
  profiles?: { email: string; full_name: string | null } | null
}

function JsonDiff({ oldData, newData }: { oldData: Record<string, unknown> | null; newData: Record<string, unknown> | null }) {
  const before = oldData ?? {}
  const after = newData ?? {}
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  const changed = [...keys].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
  if (!changed.length) return <p className="text-xs text-muted-foreground italic">No field changes detected.</p>
  return (
    <div className="space-y-1">
      {changed.map((k) => (
        <div key={k} className="grid grid-cols-3 gap-2 text-xs">
          <span className="font-medium text-muted-foreground truncate">{k}</span>
          <span className="text-destructive font-mono truncate">{oldData ? JSON.stringify(oldData[k]) : '—'}</span>
          <span className="text-emerald-600 font-mono truncate">{newData ? JSON.stringify(newData[k]) : '—'}</span>
        </div>
      ))}
    </div>
  )
}

const TABLES = [
  'daily_collections','due_collections','cashbook_entries','invoice_payments','invoices','customers',
  'expenses','receivables','payables','employees','payroll_runs','assets','transfers','forex_rates',
  'custody_submissions','ssp_exchanges','profiles','accounts',
]

function actionBadge(action: string) {
  if (action === 'INSERT') return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
  if (action === 'UPDATE') return 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-400'
  if (action === 'READ' || action === 'EXPORT') return 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
  if (action === 'LOGIN' || action === 'LOGOUT') return 'bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300'
  return 'bg-red-50 text-destructive dark:bg-red-950'
}

function severityBadge(sev: string | null) {
  if (sev === 'CRITICAL' || sev === 'HIGH') return 'text-destructive font-semibold'
  if (sev === 'MEDIUM') return 'text-amber-700 dark:text-amber-400'
  return 'text-muted-foreground'
}

const selectCls = 'rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

export default function AuditLogPage() {
  const [page, setPage]           = useState(0)
  const [tableFilter, setTable]   = useState('')
  const [actionFilter, setAction] = useState('')
  const [fromDate, setFromDate]   = useState('')
  const [toDate, setToDate]       = useState('')
  const [expanded, setExpanded]   = useState<string | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['audit_log', page, tableFilter, actionFilter, fromDate, toDate],
    queryFn: async (): Promise<{ rows: AuditEntry[]; total: number }> => {
      let q = supabase.from('audit_log').select('*, profiles(email, full_name)', { count: 'exact' })
      if (tableFilter)  q = q.eq('table_name', tableFilter)
      if (actionFilter) q = q.eq('action', actionFilter as AuditEntry['action'])
      if (fromDate)     q = q.gte('performed_at', fromDate)
      if (toDate)       q = q.lte('performed_at', toDate + 'T23:59:59')
      const from = page * PAGE_SIZE
      const { data, error, count } = await q.order('performed_at', { ascending: false }).range(from, from + PAGE_SIZE - 1)
      if (error) throw error
      return { rows: (data ?? []) as unknown as AuditEntry[], total: count ?? 0 }
    },
  })

  const rows  = data?.rows ?? []
  const total = data?.total ?? 0
  const hasFilters = !!(tableFilter || actionFilter || fromDate || toDate)

  return (
    <div>
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit Log</h1>
          <p className="text-sm text-muted-foreground mt-0.5">All create / update / delete activity across the system</p>
        </div>
        <Button variant="outline" size="sm" disabled={!rows.length}
          onClick={() => auditExportCsv({
            filename: 'audit-log.csv',
            tableName: tableFilter || 'audit_log',
            module: 'SYS',
            resourceLabel: 'Audit log CSV export',
            recordIds: rows.map((r) => r.id),
            headers: ['Timestamp', 'Table', 'Action', 'Record ID', 'Severity', 'Module', 'Correlation', 'Performed By'],
            rows: rows.map((r) => [
              r.performed_at ?? '',
              r.table_name,
              r.action,
              r.record_id,
              r.severity_level ?? '',
              r.module ?? '',
              r.request_correlation_id ?? '',
              r.profiles?.email ?? r.performed_by ?? '',
            ]),
          })}>
          <Download className="w-4 h-4 mr-1.5" />Export CSV
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-4 items-center">
        <select value={tableFilter} onChange={(e) => { setTable(e.target.value); setPage(0) }} className={selectCls}>
          <option value="">All tables</option>
          {TABLES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={actionFilter} onChange={(e) => { setAction(e.target.value); setPage(0) }} className={selectCls}>
          <option value="">All actions</option>
          <option value="INSERT">INSERT</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
          <option value="READ">READ</option>
          <option value="EXPORT">EXPORT</option>
          <option value="LOGIN">LOGIN</option>
          <option value="LOGOUT">LOGOUT</option>
        </select>
        <Input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(0) }} className="w-auto" />
        <Input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(0) }} className="w-auto" />
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={() => { setTable(''); setAction(''); setFromDate(''); setToDate(''); setPage(0) }}>
            Clear filters
          </Button>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {isLoading ? (
          <div className="flex justify-center py-10"><Spinner size="md" /></div>
        ) : rows.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted-foreground">No audit log entries found.</div>
        ) : (
          <div className="divide-y divide-border">
            <div className="hidden sm:grid grid-cols-[1fr_100px_70px_140px_170px_28px] gap-3 px-4 py-2 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">
              <span>Table · Record</span><span>Action</span><span>Fields</span><span>Performed By</span><span>Timestamp</span><span />
            </div>
            {rows.map((r) => {
              const isExp = expanded === r.id
              const changedCount = r.old_data && r.new_data
                ? Object.keys(r.new_data).filter((k) => JSON.stringify(r.old_data![k]) !== JSON.stringify(r.new_data![k])).length
                : null
              return (
                <div key={r.id}>
                  <div
                    className="flex sm:grid sm:grid-cols-[1fr_100px_70px_140px_170px_28px] items-center gap-3 px-4 py-3 hover:bg-muted/40 cursor-pointer transition-colors"
                    onClick={() => setExpanded(isExp ? null : r.id)}
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-sm">{r.table_name}</span>
                      <span className="text-xs text-muted-foreground ml-2 font-mono">{r.record_id?.slice(0, 8)}…</span>
                    </div>
                    <div>
                      <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', actionBadge(r.action))}>
                        {r.action}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground hidden sm:block">
                      {changedCount !== null ? `${changedCount} field${changedCount !== 1 ? 's' : ''}` : '—'}
                    </div>
                    <div className="text-xs text-muted-foreground truncate hidden sm:block">
                      {r.profiles?.full_name || r.profiles?.email || r.performed_by?.slice(0, 12) || '—'}
                    </div>
                    <div className="text-xs text-muted-foreground whitespace-nowrap hidden sm:block">
                      {r.performed_at ? formatDate(r.performed_at) + ' ' + new Date(r.performed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </div>
                    <ChevronRight className={cn('w-4 h-4 text-muted-foreground shrink-0 transition-transform', isExp && 'rotate-90')} />
                  </div>

                  {isExp && (
                    <div className="bg-muted/30 px-6 py-4 border-t border-border">
                      <div className="mb-3 text-xs text-muted-foreground space-y-1">
                        <p><strong>Record ID:</strong> <span className="font-mono">{r.record_id}</span></p>
                        <p><strong>Performed by:</strong> {r.profiles?.email || r.performed_by || '—'}</p>
                        <p><strong>Timestamp:</strong> {r.performed_at ? new Date(r.performed_at).toLocaleString() : '—'}</p>
                        {r.ip_address && <p><strong>IP:</strong> {r.ip_address}</p>}
                        {r.module && <p><strong>Module:</strong> {r.module}</p>}
                        {r.severity_level && (
                          <p><strong>Severity:</strong> <span className={severityBadge(r.severity_level)}>{r.severity_level}</span></p>
                        )}
                        {r.request_correlation_id && (
                          <p><strong>Correlation:</strong> <span className="font-mono">{r.request_correlation_id}</span></p>
                        )}
                        {r.log_hash && (
                          <p><strong>Log hash:</strong> <span className="font-mono text-[10px] break-all">{r.log_hash}</span></p>
                        )}
                      </div>

                      {r.action === 'UPDATE' && (
                        <>
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">
                            Changes <span className="text-destructive">before</span> → <span className="text-emerald-600">after</span>
                          </p>
                          <JsonDiff oldData={r.payload_before ?? r.old_data} newData={r.payload_after ?? r.new_data} />
                        </>
                      )}
                      {r.action === 'INSERT' && r.new_data && (
                        <>
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Created record</p>
                          <pre className="text-xs bg-background rounded-md p-3 overflow-x-auto max-h-48 border border-border">
                            {JSON.stringify(r.new_data, null, 2)}
                          </pre>
                        </>
                      )}
                      {r.action === 'DELETE' && r.old_data && (
                        <>
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Deleted record</p>
                          <pre className="text-xs bg-background rounded-md p-3 overflow-x-auto max-h-48 border border-border">
                            {JSON.stringify(r.old_data, null, 2)}
                          </pre>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
    </div>
  )
}
