import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { cn } from '@/lib/utils'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { supabase } from '../lib/supabase'
import { queryKeys } from '../lib/queryKeys'
import { formatDateTime } from '../lib/utils'
import Spinner from '../components/ui/Spinner'
import ModuleTogglesPanel from '../modules/admin/ModuleTogglesPanel'
import type { AuditLog } from '../types'

function actionBadgeCls(action: string) {
  if (action === 'INSERT') return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
  if (action === 'DELETE') return 'bg-red-50 text-destructive dark:bg-red-950'
  return 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-400'
}

function useAuditLog() {
  return useQuery({
    queryKey: queryKeys.auditLog.recent(),
    queryFn: async (): Promise<AuditLog[]> => {
      const { data, error } = await supabase
        .from('audit_log')
        .select('*')
        .order('performed_at', { ascending: false })
        .limit(100)
      if (error) throw error
      return data ?? []
    },
  })
}

export default function SettingsPage() {
  const { data: auditLog = [], isLoading: auditLoading } = useAuditLog()
  const [tab, setTab] = useState<'modules' | 'audit'>('modules')

  return (
    <div>
      <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Company profile, module visibility, and system preferences
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/admin/users" className="text-sm text-primary hover:underline">
            User management →
          </Link>
          <span className="rounded-md bg-purple-50 dark:bg-purple-900/20 px-2 py-1 text-xs font-medium text-purple-700 dark:text-purple-400 border border-purple-200 dark:border-purple-800">
            Admin only
          </span>
        </div>
      </div>

      <div className="mb-6 flex border-b border-border">
        {(['modules', 'audit'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn(
              'pb-2 px-1 mr-4 text-sm font-medium border-b-2 -mb-px transition-colors',
              tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t === 'modules' ? 'Modules & company' : 'Audit log'}
          </button>
        ))}
      </div>

      {tab === 'modules' && (
        <div className="max-w-2xl">
          <ModuleTogglesPanel showUserManagementLink />
        </div>
      )}

      {tab === 'audit' && (
        <div>
          <p className="text-sm text-muted-foreground mb-4">
            Last 100 audit log entries (read-only). For full search and export, open{' '}
            <Link to="/admin/audit-log" className="text-primary hover:underline">Audit log</Link>.
          </p>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {auditLoading ? (
              <div className="flex justify-center py-10"><Spinner size="md" /></div>
            ) : auditLog.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted-foreground">No audit entries yet.</div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Table</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Performed by</TableHead>
                    <TableHead>At</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditLog.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="font-mono text-xs">{entry.table_name}</TableCell>
                      <TableCell>
                        <span className={cn('inline-flex rounded px-1.5 py-0.5 text-xs font-medium', actionBadgeCls(entry.action))}>
                          {entry.action}
                        </span>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground font-mono">
                        {entry.performed_by ? `${entry.performed_by.slice(0, 8)}…` : '—'}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{formatDateTime(entry.performed_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
