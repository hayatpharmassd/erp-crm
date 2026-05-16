import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import { formatUSD, formatSSP, formatDate } from '@/lib/utils'
import { useCustodySubmissions } from './useCustodySubmissions'
import type { BadgeVariant } from '@/components/ui/Badge'
import type { AppRole } from '@/types'

const HOLDER_ROLES: AppRole[] = ['wholesale_manager', 'accounting_assistant', 'admin']

type BalRow = {
  profile_id: string
  currency: string
  balance: number
  profiles: { full_name: string | null; app_role: string | null; email: string | null } | null
}

function statusVariant(s: string): BadgeVariant {
  if (s === 'confirmed') return 'green'
  if (s === 'discrepancy') return 'red'
  return 'amber'
}

function roleLabel(role: string) {
  return role.replace(/_/g, ' ')
}

export interface CustodyOversightPanelProps {
  /** Tighter layout for dashboard embed (no recent submissions). */
  compact?: boolean
}

export default function CustodyOversightPanel({ compact = false }: CustodyOversightPanelProps) {
  const { data: allCustodyBalances = [], isLoading: loadingBalances } = useQuery({
    queryKey: queryKeys.custody.allBalances(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('custody_balances')
        .select('profile_id, currency, balance, profiles(full_name, app_role, email)')
      if (error) throw error
      return (data ?? []) as BalRow[]
    },
  })

  const { data: holderProfiles = [], isLoading: loadingProfiles } = useQuery({
    queryKey: queryKeys.custody.holderProfiles(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, app_role, email')
        .in('app_role', HOLDER_ROLES)
        .eq('status', 'active')
      if (error) throw error
      return data ?? []
    },
  })

  const { data: allSubs = [], isLoading: loadingSubs } = useCustodySubmissions()
  const recentSubs = useMemo(() => allSubs.slice(0, 18), [allSubs])

  const rows = useMemo(() => {
    const fromBalances = (allCustodyBalances as BalRow[]).reduce<
      Record<string, { name: string; role: string; usd: number; ssp: number }>
    >((acc, b) => {
      const name =
        b.profiles?.full_name?.trim() ||
        b.profiles?.email ||
        b.profile_id
      const role = b.profiles?.app_role ?? ''
      if (!acc[b.profile_id]) acc[b.profile_id] = { name, role, usd: 0, ssp: 0 }
      if (b.currency === 'USD') acc[b.profile_id].usd += Number(b.balance) || 0
      if (b.currency === 'SSP') acc[b.profile_id].ssp += Number(b.balance) || 0
      return acc
    }, {})

    const byId = new Map<string, { name: string; role: string; usd: number; ssp: number }>()

    for (const p of holderProfiles) {
      const b = fromBalances[p.id]
      byId.set(p.id, {
        name: p.full_name?.trim() || p.email || p.id,
        role: p.app_role,
        usd: b?.usd ?? 0,
        ssp: b?.ssp ?? 0,
      })
    }

    for (const [id, b] of Object.entries(fromBalances)) {
      if (!byId.has(id)) {
        byId.set(id, { name: b.name, role: b.role, usd: b.usd, ssp: b.ssp })
      }
    }

    return [...byId.entries()]
      .map(([profileId, v]) => ({ profileId, ...v }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [allCustodyBalances, holderProfiles])

  const totals = useMemo(
    () => rows.reduce((acc, r) => ({ usd: acc.usd + r.usd, ssp: acc.ssp + r.ssp }), { usd: 0, ssp: 0 }),
    [rows],
  )

  const loading = loadingBalances || loadingProfiles

  return (
    <div className={compact ? 'space-y-3' : 'space-y-8'}>
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-10">
            <Spinner size="md" />
          </div>
        ) : rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">
            No active wholesale managers, accounting assistants, or admins on file, and no custody balance rows.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Role</TableHead>
                <TableHead className="text-right">USD</TableHead>
                <TableHead className="text-right">SSP</TableHead>
                <TableHead className="text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const hasCash = r.usd > 0 || r.ssp > 0
                return (
                  <TableRow key={r.profileId}>
                    <TableCell className="font-medium">{r.name}</TableCell>
                    <TableCell className="text-muted-foreground capitalize text-sm">{roleLabel(r.role)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatUSD(r.usd)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatSSP(r.ssp)}</TableCell>
                    <TableCell className="text-right">
                      <span className={hasCash ? 'text-amber-700 dark:text-amber-300 text-xs font-medium' : 'text-xs text-muted-foreground'}>
                        {hasCash ? 'Holding cash' : 'Clear'}
                      </span>
                    </TableCell>
                  </TableRow>
                )
              })}
              <TableRow className="bg-muted/40 font-medium">
                <TableCell colSpan={2}>Organization total</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{formatUSD(totals.usd)}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">{formatSSP(totals.ssp)}</TableCell>
                <TableCell />
              </TableRow>
            </TableBody>
          </Table>
        )}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link to="/reports/discrepancy" className="text-primary hover:underline">
            Custody discrepancies →
          </Link>
        </div>
      )}

      {!compact && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <h2 className="text-sm font-semibold">Recent custody handovers</h2>
            {loadingSubs ? <Spinner size="sm" /> : null}
          </div>
          {recentSubs.length === 0 && !loadingSubs ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">No submissions yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead className="text-right">USD</TableHead>
                  <TableHead className="text-right">SSP</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentSubs.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="text-muted-foreground whitespace-nowrap">{formatDate(s.submission_date)}</TableCell>
                    <TableCell className="max-w-[140px] truncate">{s.from_profile?.full_name || s.from_profile?.email || '—'}</TableCell>
                    <TableCell className="max-w-[140px] truncate">{s.to_profile?.full_name || s.to_profile?.email || '—'}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatUSD(s.amount_usd)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{formatSSP(s.amount_ssp)}</TableCell>
                    <TableCell><Badge label={s.status} variant={statusVariant(s.status)} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
    </div>
  )
}
