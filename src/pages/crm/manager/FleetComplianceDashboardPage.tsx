import { Link, Navigate } from 'react-router-dom'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ShieldAlert } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'
import { useManagerTeamRepIds } from '@/modules/governance/useManagerTeamRepIds'
import { jubaTodayISO } from '@/modules/hife/dailyFlow/jubaDate'
import { cn } from '@/lib/utils'

type AssetMini = {
  asset_kind: string
  expiry_date: string
  insurance_expiry: string | null
  sticker_expiry: string | null
  fire_extinguisher_expiry: string | null
}

type VehicleRow = {
  id: string
  label: string
  plate: string | null
  insurance_expiry: string | null
  sticker_expiry: string | null
  fire_extinguisher_expiry: string | null
  last_odometer_km: number | null
  last_service_km: number | null
  assignee?: { full_name: string | null } | null
  fleet_assets?: AssetMini[] | null
}

function earliestIso(...vals: (string | null | undefined)[]): string | null {
  const xs = vals.filter(Boolean) as string[]
  if (!xs.length) return null
  return xs.map((v) => v.slice(0, 10)).sort()[0] ?? null
}

function mergeExpiry(
  vehicleCol: string | null,
  assets: AssetMini[] | undefined,
  kind: 'insurance' | 'sticker' | 'fire_extinguisher',
): string | null {
  const fromRows: string[] = []
  for (const a of assets ?? []) {
    if (a.asset_kind !== kind) continue
    fromRows.push(a.expiry_date)
    if (a.insurance_expiry) fromRows.push(a.insurance_expiry)
    if (a.sticker_expiry) fromRows.push(a.sticker_expiry)
    if (a.fire_extinguisher_expiry) fromRows.push(a.fire_extinguisher_expiry)
  }
  return earliestIso(vehicleCol, ...fromRows)
}

function daysUntil(today: string, expiryIso: string | null): number | null {
  if (!expiryIso) return null
  const e = expiryIso.slice(0, 10)
  const t0 = new Date(`${today}T12:00:00Z`).getTime()
  const e0 = new Date(`${e}T12:00:00Z`).getTime()
  return Math.round((e0 - t0) / 86400000)
}

type Rag = 'red' | 'amber' | 'green' | 'muted'

function expiryRag(days: number | null): Rag {
  if (days == null) return 'muted'
  if (days < 0) return 'red'
  if (days <= 30) return 'red'
  if (days <= 90) return 'amber'
  return 'green'
}

function serviceRag(odo: number | null, svc: number | null): Rag {
  if (odo == null || svc == null) return 'muted'
  const delta = odo - svc
  if (delta > 4500) return 'red'
  if (delta > 3500) return 'amber'
  return 'green'
}

function RagDot({ status }: { status: Rag }) {
  const cls =
    status === 'red'
      ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.65)]'
      : status === 'amber'
        ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.55)]'
        : status === 'green'
          ? 'bg-emerald-500 shadow-[0_0_10px_rgba(52,211,153,0.45)]'
          : 'bg-zinc-600'
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${cls}`} title={status} />
}

export default function FleetComplianceDashboardPage() {
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)
  const today = jubaTodayISO()

  const teamQ = useManagerTeamRepIds(profile?.id, effectiveRole)
  const teamIds = teamQ.data ?? []
  const teamKey = [...teamIds].sort().join(',')

  const fleetQ = useQuery({
    queryKey: ['fleet_compliance', teamKey],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_vehicles')
        .select(
          `
          id, label, plate, insurance_expiry, sticker_expiry, fire_extinguisher_expiry,
          last_odometer_km, last_service_km,
          assignee:profiles!fleet_vehicles_assigned_profile_id_fkey(full_name),
          fleet_assets(asset_kind, expiry_date, insurance_expiry, sticker_expiry, fire_extinguisher_expiry)
        `,
        )
        .in('assigned_profile_id', teamIds)
        .order('label')
      if (error) throw error
      return (data ?? []) as VehicleRow[]
    },
  })

  const critical = useMemo(() => {
    const rows = fleetQ.data ?? []
    const out: { id: string; label: string; rep: string; kind: string; days: number; iso: string }[] = []
    for (const v of rows) {
      const assets = v.fleet_assets ?? undefined
      const ins = mergeExpiry(v.insurance_expiry, assets, 'insurance')
      const stk = mergeExpiry(v.sticker_expiry, assets, 'sticker')
      const dIns = daysUntil(today, ins)
      const dStk = daysUntil(today, stk)
      if (dIns != null && dIns <= 30 && ins) {
        out.push({ id: `${v.id}-ins`, label: v.label, rep: v.assignee?.full_name ?? '—', kind: 'Insurance', days: dIns, iso: ins })
      }
      if (dStk != null && dStk <= 30 && stk) {
        out.push({ id: `${v.id}-stk`, label: v.label, rep: v.assignee?.full_name ?? '—', kind: 'Road sticker', days: dStk, iso: stk })
      }
    }
    return out
  }, [fleetQ.data, today])

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-6xl">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Governance · Zero-drag fleet"
          title="Fleet & compliance"
          subtitle={`Tactical overview — Juba ${today}. Insurance & road stickers under 30 days are escalated. Service Δ flags when odometer minus last service exceeds 4,500 km.`}
        >
          <div className="flex flex-wrap gap-3 text-xs">
            <Link to="/crm" className="font-medium text-cyan-200/90 hover:text-cyan-100">
              ← CRM home
            </Link>
            <Link to="/crm/manager/fleet-asset-vault" className="font-medium text-amber-200/85 hover:text-amber-100">
              Asset vault (photo audits)
            </Link>
            <Link to="/crm/manager/fuel-management" className="font-medium text-emerald-200/85 hover:text-emerald-100">
              Fuel roster & payout queue
            </Link>
          </div>

          {teamQ.isLoading || fleetQ.isLoading ? (
            <Spinner size="md" />
          ) : teamIds.length === 0 ? (
            <p className="text-sm text-zinc-400">No reps on your roster.</p>
          ) : (
            <>
              {critical.length > 0 ? (
                <div className="rounded-xl border border-rose-500/35 bg-rose-950/40 px-4 py-3 space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-rose-200/90 flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4" aria-hidden />
                    Regulatory · under 30 days
                  </p>
                  <ul className="text-xs text-rose-100/90 space-y-1.5">
                    {critical.map((c) => (
                      <li key={c.id}>
                        <span className="font-medium text-white">{c.label}</span> · {c.rep} · {c.kind} ·{' '}
                        {c.days < 0 ? (
                          <span className="text-rose-300">expired {c.iso}</span>
                        ) : (
                          <span>
                            {c.days}d to {c.iso}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-xs text-zinc-500 rounded-lg border border-white/[0.06] bg-black/30 px-3 py-2">
                  No insurance or sticker renewals inside the 30-day window.
                </p>
              )}

              <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-black/20">
                <table className="w-full text-left text-xs text-zinc-300">
                  <thead className="border-b border-white/10 bg-black/50 text-zinc-500 uppercase tracking-wide">
                    <tr>
                      <th className="px-3 py-2 font-medium">Vehicle</th>
                      <th className="px-3 py-2 font-medium">Rep</th>
                      <th className="px-3 py-2 font-medium">Insurance</th>
                      <th className="px-3 py-2 font-medium">Sticker</th>
                      <th className="px-3 py-2 font-medium">Fire ext.</th>
                      <th className="px-3 py-2 font-medium">Service Δ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(fleetQ.data ?? []).map((v) => {
                      const assets = v.fleet_assets ?? undefined
                      const ins = mergeExpiry(v.insurance_expiry, assets, 'insurance')
                      const stk = mergeExpiry(v.sticker_expiry, assets, 'sticker')
                      const fire = mergeExpiry(v.fire_extinguisher_expiry, assets, 'fire_extinguisher')
                      const dIns = daysUntil(today, ins)
                      const dStk = daysUntil(today, stk)
                      const insR = expiryRag(dIns)
                      const stkR = expiryRag(dStk)
                      const fireR = expiryRag(daysUntil(today, fire))
                      const odo = v.last_odometer_km != null ? Number(v.last_odometer_km) : null
                      const svc = v.last_service_km != null ? Number(v.last_service_km) : null
                      const svcR = serviceRag(odo, svc)
                      const urgentReg = (dIns != null && dIns <= 30) || (dStk != null && dStk <= 30)
                      return (
                        <tr
                          key={v.id}
                          className={cn(
                            'border-b border-white/[0.06]',
                            urgentReg && 'bg-rose-500/[0.07] ring-1 ring-inset ring-rose-500/25',
                            svcR === 'red' && !urgentReg && 'bg-amber-500/[0.06]',
                          )}
                        >
                          <td className="px-3 py-2 text-white">
                            {v.label}
                            <span className="block text-zinc-500">{v.plate ?? '—'}</span>
                          </td>
                          <td className="px-3 py-2">{v.assignee?.full_name ?? '—'}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-2">
                              <RagDot status={insR} />
                              <span className={cn(dIns != null && dIns <= 30 && 'text-rose-200 font-medium')}>
                                {ins ?? '—'}
                                {dIns != null && dIns <= 30 ? ` (${dIns}d)` : ''}
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-2">
                              <RagDot status={stkR} />
                              <span className={cn(dStk != null && dStk <= 30 && 'text-rose-200 font-medium')}>
                                {stk ?? '—'}
                                {dStk != null && dStk <= 30 ? ` (${dStk}d)` : ''}
                              </span>
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-2">
                              <RagDot status={fireR} />
                              {fire ?? '—'}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-2">
                              <RagDot status={svcR} />
                              {odo != null && svc != null ? `${(odo - svc).toLocaleString()} km` : '—'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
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
