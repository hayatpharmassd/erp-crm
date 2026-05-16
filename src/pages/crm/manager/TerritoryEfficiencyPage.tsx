import { useMemo } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'
import { useManagerTeamRepIds } from '@/modules/governance/useManagerTeamRepIds'
import { jubaWeekMondayISO, jubaWeekSubmittedAtRangeUtcStrings, jubaWeekSundayISO } from '@/modules/hife/reporting/jubaWeek'

type Row = {
  id: string
  name: string
  visits: number
  fuelUsd: number
  costPerVisit: number | null
}

type ChartPayload = {
  name: string
  fullName: string
  cpv: number
  visits: number
  fuelUsd: number
}

function CpvTooltip({ active, payload }: { active?: boolean; payload?: { payload: ChartPayload }[] }) {
  if (!active || !payload?.length) return null
  const p = payload[0]?.payload as ChartPayload | undefined
  if (!p) return null
  const visits = p.visits
  const fuel = p.fuelUsd
  const line =
    visits === 0
      ? `No visits this week — recorded fuel $${fuel.toFixed(2)}`
      : `Fuel $${fuel.toFixed(2)} ÷ ${visits} visits = $${p.cpv.toFixed(2)} / visit`
  return (
    <div className="rounded-lg border border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 shadow-xl">
      <p className="font-medium text-white">{p.fullName}</p>
      <p className="mt-1 text-zinc-400">{line}</p>
    </div>
  )
}

export default function TerritoryEfficiencyPage() {
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)

  const teamQ = useManagerTeamRepIds(profile?.id, effectiveRole)
  const teamIds = teamQ.data ?? []
  const monday = useMemo(() => jubaWeekMondayISO(), [])
  const sunday = useMemo(() => jubaWeekSundayISO(monday), [monday])

  const efficiencyQ = useQuery({
    queryKey: ['territory_efficiency', monday, [...teamIds].sort().join(',')],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { start, end } = jubaWeekSubmittedAtRangeUtcStrings(monday, sunday)

      const [profilesRes, fuelRes, pharmRes, docRes] = await Promise.all([
        supabase.from('profiles').select('id, full_name').in('id', teamIds),
        supabase.from('fuel_advances').select('profile_id, amount_usd').eq('week_start_date', monday).in('profile_id', teamIds),
        supabase
          .from('crm_pharmacy_smart_visits')
          .select('profile_id')
          .gte('submitted_at', start)
          .lte('submitted_at', end)
          .in('profile_id', teamIds),
        supabase
          .from('crm_doctor_smart_visits')
          .select('profile_id')
          .gte('submitted_at', start)
          .lte('submitted_at', end)
          .in('profile_id', teamIds),
      ])

      if (profilesRes.error) throw profilesRes.error
      if (fuelRes.error) throw fuelRes.error
      if (pharmRes.error) throw pharmRes.error
      if (docRes.error) throw docRes.error

      const visitCount = new Map<string, number>()
      for (const row of pharmRes.data ?? []) {
        const id = row.profile_id
        visitCount.set(id, (visitCount.get(id) ?? 0) + 1)
      }
      for (const row of docRes.data ?? []) {
        const id = row.profile_id
        visitCount.set(id, (visitCount.get(id) ?? 0) + 1)
      }

      const fuelByProfile = new Map<string, number>()
      for (const row of fuelRes.data ?? []) {
        const amt = typeof row.amount_usd === 'string' ? parseFloat(row.amount_usd) : Number(row.amount_usd)
        fuelByProfile.set(row.profile_id, Number.isFinite(amt) ? amt : 0)
      }

      const rows: Row[] = (profilesRes.data ?? []).map((p) => {
        const visits = visitCount.get(p.id) ?? 0
        const fuelUsd = fuelByProfile.get(p.id) ?? 0
        const costPerVisit = visits > 0 ? fuelUsd / visits : null
        return {
          id: p.id,
          name: p.full_name ?? p.id.slice(0, 8),
          visits,
          fuelUsd,
          costPerVisit,
        }
      })

      rows.sort((a, b) => (b.costPerVisit ?? -1) - (a.costPerVisit ?? -1))
      return rows
    },
  })

  const chartData = useMemo(
    () =>
      (efficiencyQ.data ?? []).map((r) => ({
        name: r.name.length > 14 ? `${r.name.slice(0, 12)}…` : r.name,
        fullName: r.name,
        cpv: r.costPerVisit == null ? 0 : Math.round(r.costPerVisit * 100) / 100,
        visits: r.visits,
        fuelUsd: r.fuelUsd,
      })),
    [efficiencyQ.data],
  )

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-5xl">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Governance · Field economics"
          title="Territory efficiency"
          subtitle={`Cost per smart visit (weekly performance fuel ÷ pharmacy + doctor smart visits) for the Juba week starting ${monday}. Lower is more fuel-efficient for the same visit volume — not a measure of personal time.`}
        >
          <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
            ← CRM home
          </Link>

          {teamQ.isLoading || efficiencyQ.isLoading ? (
            <Spinner size="md" />
          ) : teamIds.length === 0 ? (
            <p className="text-sm text-zinc-400">No reps on your roster.</p>
          ) : (
            <>
              <div className="h-72 w-full rounded-xl border border-white/[0.08] bg-black/30 p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: '#a1a1aa', fontSize: 11 }} interval={0} angle={-28} textAnchor="end" height={70} />
                    <YAxis
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      label={{ value: 'USD / visit', angle: -90, position: 'insideLeft', fill: '#71717a', fontSize: 11 }}
                    />
                    <Tooltip content={<CpvTooltip />} />
                    <Bar dataKey="cpv" fill="rgba(56,189,248,0.75)" radius={[4, 4, 0, 0]} name="Cost / visit" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
                <table className="w-full text-left text-xs text-zinc-300">
                  <thead className="border-b border-white/10 bg-black/40 text-zinc-500 uppercase tracking-wide">
                    <tr>
                      <th className="px-3 py-2 font-medium">Rep</th>
                      <th className="px-3 py-2 font-medium">Visits</th>
                      <th className="px-3 py-2 font-medium">Fuel (week)</th>
                      <th className="px-3 py-2 font-medium">USD / visit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(efficiencyQ.data ?? []).map((r) => (
                      <tr key={r.id} className="border-b border-white/[0.06]">
                        <td className="px-3 py-2 text-white">{r.name}</td>
                        <td className="px-3 py-2">{r.visits}</td>
                        <td className="px-3 py-2">${r.fuelUsd.toFixed(2)}</td>
                        <td className="px-3 py-2">{r.costPerVisit == null ? '—' : `$${r.costPerVisit.toFixed(2)}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
