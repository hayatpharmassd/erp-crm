import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, MapPin, Timer } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canAccessIntegrityDashboard } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'
import {
  gpsVarianceFlag,
  MIN_DOCTOR_VISIT_DURATION_SEC,
  MIN_PHARMACY_VISIT_DURATION_SEC,
  visitDurationSeconds,
} from '@/modules/hife/field/visitIntegrity'
import { cn } from '@/lib/utils'

type FacilityMini = {
  id: string
  name: string
  latitude: number | null
  longitude: number | null
}

type PharmVisitRow = {
  id: string
  submitted_at: string
  visit_started_at: string | null
  submit_latitude: number | null
  submit_longitude: number | null
  facility_id: string
  profile_id: string
  crm_health_facilities: FacilityMini | null
  profiles: { full_name: string | null } | null
}

type DoctorVisitRow = {
  id: string
  submitted_at: string
  visit_started_at: string | null
  submit_latitude: number | null
  submit_longitude: number | null
  facility_id: string
  profile_id: string
  coaching_subject_profile_id: string | null
  crm_health_facilities: FacilityMini | null
  profile: { full_name: string | null } | null
}

function windowSinceIso(days: number): string {
  return new Date(Date.now() - days * 86400000).toISOString()
}

export default function FieldIntegrityDashboardPage() {
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canAccessIntegrityDashboard(effectiveRole)

  const [days, setDays] = useState(14)

  const pharmQ = useQuery({
    queryKey: ['integrity_pharm_visits', days],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_pharmacy_smart_visits')
        .select(
          `
          id,
          submitted_at,
          visit_started_at,
          submit_latitude,
          submit_longitude,
          facility_id,
          profile_id,
          crm_health_facilities(id,name,latitude,longitude),
          profiles(full_name)
        `,
        )
        .gte('submitted_at', windowSinceIso(days))
        .order('submitted_at', { ascending: false })
        .limit(350)
      if (error) throw error
      return (data ?? []) as PharmVisitRow[]
    },
  })

  const doctorQ = useQuery({
    queryKey: ['integrity_doctor_visits', days],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_doctor_smart_visits')
        .select(
          `
          id,
          submitted_at,
          visit_started_at,
          submit_latitude,
          submit_longitude,
          facility_id,
          profile_id,
          coaching_subject_profile_id,
          profile:profiles!crm_doctor_smart_visits_profile_id_fkey(full_name),
          crm_health_facilities(id,name,latitude,longitude)
        `,
        )
        .gte('submitted_at', windowSinceIso(days))
        .order('submitted_at', { ascending: false })
        .limit(350)
      if (error) throw error
      return (data ?? []) as DoctorVisitRow[]
    },
  })

  const pharmAlerts = useMemo(() => {
    const rows = pharmQ.data ?? []
    return rows
      .map((r) => {
        const fac = r.crm_health_facilities
        const gps = gpsVarianceFlag({
          facilityLat: fac?.latitude ?? null,
          facilityLon: fac?.longitude ?? null,
          submitLat: r.submit_latitude,
          submitLon: r.submit_longitude,
        })
        const dur = visitDurationSeconds(r.visit_started_at, r.submitted_at)
        const tooFast =
          dur != null && dur > 0 && dur < MIN_PHARMACY_VISIT_DURATION_SEC ? true : false
        const severity =
          (gps.flagged ? 1 : 0) + (tooFast ? 1 : 0)
        return {
          kind: 'Pharmacy' as const,
          id: r.id,
          submitted_at: r.submitted_at,
          rep: r.profiles?.full_name ?? '—',
          facility: fac?.name ?? r.facility_id.slice(0, 8),
          gpsFlagged: gps.flagged,
          gpsMeters: gps.meters,
          tooFast,
          durSec: dur,
          missingFacilityGeo: fac?.latitude == null || fac?.longitude == null,
          severity,
        }
      })
      .filter((x) => x.severity > 0)
      .sort((a, b) => b.severity - a.severity)
  }, [pharmQ.data])

  const doctorAlerts = useMemo(() => {
    const rows = doctorQ.data ?? []
    return rows
      .map((r) => {
        const fac = r.crm_health_facilities
        const gps = gpsVarianceFlag({
          facilityLat: fac?.latitude ?? null,
          facilityLon: fac?.longitude ?? null,
          submitLat: r.submit_latitude,
          submitLon: r.submit_longitude,
        })
        const dur = visitDurationSeconds(r.visit_started_at, r.submitted_at)
        const tooFast =
          dur != null && dur > 0 && dur < MIN_DOCTOR_VISIT_DURATION_SEC ? true : false
        const severity = (gps.flagged ? 1 : 0) + (tooFast ? 1 : 0)
        return {
          kind: 'Doctor' as const,
          id: r.id,
          submitted_at: r.submitted_at,
          rep: r.profile?.full_name ?? '—',
          coachVisit: !!r.coaching_subject_profile_id,
          facility: fac?.name ?? r.facility_id.slice(0, 8),
          gpsFlagged: gps.flagged,
          gpsMeters: gps.meters,
          tooFast,
          durSec: dur,
          missingFacilityGeo: fac?.latitude == null || fac?.longitude == null,
          severity,
        }
      })
      .filter((x) => x.severity > 0)
      .sort((a, b) => b.severity - a.severity)
  }, [doctorQ.data])

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  const loading = pharmQ.isLoading || doctorQ.isLoading

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Sales manager · Integrity"
          title="Field integrity alerts"
          subtitle="GPS variance versus facility anchors when coordinates exist, and suspicious dwell times (under 2 minutes from flow start to submit)."
        >
          <div className="flex flex-wrap items-center gap-3 justify-between">
            <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
              ← CRM home
            </Link>
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span>Window</span>
              <select
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="rounded-md border border-white/15 bg-black/40 px-2 py-1 text-white"
              >
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              <IntegrityTable title="Doctor visits — alerts" rows={doctorAlerts} />
              <IntegrityTable title="Pharmacy visits — alerts" rows={pharmAlerts} />
            </div>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}

function IntegrityTable({
  title,
  rows,
}: {
  title: string
  rows: Array<{
    kind: string
    id: string
    submitted_at: string
    rep: string
    facility: string
    gpsFlagged: boolean
    gpsMeters: number | null
    tooFast: boolean
    durSec: number | null
    missingFacilityGeo: boolean
    coachVisit?: boolean
  }>
}) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 overflow-hidden">
      <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <AlertTriangle className="w-4 h-4 text-amber-400/90 shrink-0" aria-hidden />
        <p className="text-sm font-semibold text-white">{title}</p>
        <span className="text-[11px] text-zinc-500 ml-auto tabular-nums">{rows.length} rows</span>
      </div>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-zinc-950/95 backdrop-blur border-b border-white/[0.06]">
            <tr className="text-[10px] uppercase tracking-wider text-zinc-500">
              <th className="px-3 py-2 font-medium">When</th>
              <th className="px-3 py-2 font-medium">Rep</th>
              <th className="px-3 py-2 font-medium">Facility</th>
              <th className="px-3 py-2 font-medium">Flags</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-zinc-500">
                  No integrity alerts in this window (or facility geo not configured).
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="text-zinc-200 hover:bg-white/[0.03]">
                  <td className="px-3 py-2 tabular-nums text-zinc-400 whitespace-nowrap">
                    {new Date(r.submitted_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-white">{r.rep}</span>
                    {r.coachVisit ? (
                      <span className="ml-1 text-[10px] text-amber-300/90">· coach</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 max-w-[140px] truncate">{r.facility}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {r.gpsFlagged ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-200 ring-1 ring-rose-400/25">
                          <MapPin className="w-3 h-3" aria-hidden />
                          GPS &gt;500m
                          {r.gpsMeters != null ? (
                            <span className="tabular-nums opacity-90">
                              ({Math.round(r.gpsMeters)}m)
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                      {r.tooFast ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] text-violet-100 ring-1 ring-violet-400/25">
                          <Timer className="w-3 h-3" aria-hidden />
                          &lt;2 min
                          {r.durSec != null ? (
                            <span className="tabular-nums opacity-90">({r.durSec}s)</span>
                          ) : null}
                        </span>
                      ) : null}
                      {r.missingFacilityGeo ? (
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] ring-1',
                            !r.gpsFlagged && !r.tooFast
                              ? 'bg-zinc-500/15 text-zinc-300 ring-zinc-400/20'
                              : 'bg-zinc-700/20 text-zinc-400 ring-zinc-500/15',
                          )}
                        >
                          No facility geo
                        </span>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
