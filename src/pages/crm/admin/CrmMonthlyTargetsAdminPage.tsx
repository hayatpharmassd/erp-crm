import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage } from '@/lib/utils'
import { jubaMonthFirstISO } from '@/modules/hife/reporting/monthlyStrategicHelpers'
import type { Database } from '@/types/database'

type TargetRow = Database['public']['Tables']['crm_monthly_targets']['Row']
type Currency = Database['public']['Enums']['currency']

type RepRow = {
  id: string
  full_name: string
  email: string
  app_role: string
  payroll_currency: Currency | null
}

export default function CrmMonthlyTargetsAdminPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const allowed = effectiveRole === 'admin' || effectiveRole === 'ceo'

  const [monthFirst, setMonthFirst] = useState(() => jubaMonthFirstISO())
  const [drafts, setDrafts] = useState<Record<string, string>>({})

  const repsQ = useQuery({
    queryKey: ['profiles_field_reps_targets'],
    enabled: allowed,
    queryFn: async (): Promise<RepRow[]> => {
      const { data: profs, error: pe } = await supabase
        .from('profiles')
        .select('id, full_name, email, app_role')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
      if (pe) throw pe
      const ids = (profs ?? []).map((p) => p.id)
      let emps: { profile_id: string | null; currency: Currency }[] = []
      if (ids.length > 0) {
        const { data, error: ee } = await supabase.from('employees').select('profile_id, currency').in('profile_id', ids)
        if (ee) throw ee
        emps = data ?? []
      }
      const curMap = new Map<string, Currency>()
      for (const e of emps ?? []) {
        if (e.profile_id) curMap.set(e.profile_id, e.currency)
      }
      return (profs ?? []).map((p) => ({
        id: p.id,
        full_name: p.full_name ?? '',
        email: p.email ?? '',
        app_role: p.app_role ?? '',
        payroll_currency: curMap.get(p.id) ?? null,
      }))
    },
  })

  const targetsQ = useQuery({
    queryKey: ['crm_monthly_targets_admin', monthFirst],
    enabled: allowed && !!monthFirst,
    queryFn: async () => {
      const { data, error } = await supabase.from('crm_monthly_targets').select('*').eq('target_month', monthFirst)
      if (error) throw error
      return data ?? []
    },
  })

  const targetByProfile = useMemo(() => {
    const m = new Map<string, TargetRow>()
    for (const r of targetsQ.data ?? []) {
      m.set(r.profile_id, r)
    }
    return m
  }, [targetsQ.data])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const rows: Database['public']['Tables']['crm_monthly_targets']['Insert'][] = []
      for (const rep of repsQ.data ?? []) {
        const raw = drafts[rep.id]
        if (raw === undefined) continue
        const t = raw.trim()
        if (t === '') continue
        const n = Number(t)
        if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid amount for ${rep.full_name}.`)
        const existing = targetByProfile.get(rep.id)
        rows.push({
          profile_id: rep.id,
          target_month: monthFirst,
          target_amount: Math.round(n * 100) / 100,
          currency: existing?.currency ?? rep.payroll_currency ?? 'USD',
          notes: existing?.notes ?? null,
        })
      }
      if (rows.length === 0) throw new Error('Nothing to save — edit at least one amount.')
      const { error } = await supabase.from('crm_monthly_targets').upsert(rows, {
        onConflict: 'profile_id,target_month',
      })
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Monthly targets saved.')
      setDrafts({})
      await qc.invalidateQueries({ queryKey: ['crm_monthly_targets_admin', monthFirst] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  function displayAmount(repId: string): string {
    if (drafts[repId] !== undefined) return drafts[repId]
    const row = targetByProfile.get(repId)
    return row ? String(row.target_amount) : ''
  }

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  const ym = monthFirst.slice(0, 7)

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-5xl">
        <Link to="/crm" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" />
          HIFE CRM
        </Link>

        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Admin · Target Center"
          title="Monthly rep targets"
          subtitle="Set organization quotas per profile month; reps see defaults on Monthly strategic when no draft override exists yet."
        >
          <div className="flex flex-wrap items-end gap-4">
            <div className="space-y-1.5">
              <Label className="text-zinc-400 text-xs uppercase tracking-widest">Month</Label>
              <Input
                type="month"
                className="bg-black/40 border-white/10 text-white w-[180px]"
                value={ym}
                onChange={(e) => {
                  const v = e.target.value
                  if (!v) return
                  setMonthFirst(`${v}-01`)
                  setDrafts({})
                }}
              />
            </div>
            <Button type="button" variant="outline" className="border-white/15 bg-black/30" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>

          {repsQ.isLoading || targetsQ.isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="mt-6 rounded-xl border border-white/[0.07] overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="text-zinc-400">Rep</TableHead>
                    <TableHead className="text-zinc-400">Role</TableHead>
                    <TableHead className="text-zinc-400">Payroll CCY</TableHead>
                    <TableHead className="text-zinc-400 text-right">Target amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(repsQ.data ?? []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-zinc-500 text-sm">
                        No sales or marketing representative profiles found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    (repsQ.data ?? []).map((rep) => {
                      const row = targetByProfile.get(rep.id)
                      const ccy = row?.currency ?? rep.payroll_currency ?? 'USD'
                      return (
                        <TableRow key={rep.id} className="border-white/10">
                          <TableCell className="text-zinc-100 font-medium">{rep.full_name || rep.email}</TableCell>
                          <TableCell className="text-zinc-400 text-xs capitalize">{rep.app_role.replace(/_/g, ' ')}</TableCell>
                          <TableCell className="text-zinc-300 tabular-nums text-xs">{ccy}</TableCell>
                          <TableCell className="text-right">
                            <Input
                              className="bg-black/40 border-white/10 text-white text-right inline-block w-36 ml-auto tabular-nums"
                              type="number"
                              min={0}
                              step="0.01"
                              placeholder="—"
                              value={displayAmount(rep.id)}
                              onChange={(e) => setDrafts((d) => ({ ...d, [rep.id]: e.target.value }))}
                            />
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
