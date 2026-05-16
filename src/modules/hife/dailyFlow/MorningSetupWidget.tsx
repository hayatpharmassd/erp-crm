import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ClipboardList, Moon, Sunrise } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../../lib/supabase'
import { cn, getErrorMessage } from '../../../lib/utils'
import { useAuth } from '../../../hooks/useAuth'
import { useMyEmployee } from '../useMyEmployee'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import type { Json } from '../../../types/database'
import {
  CRM_FIELD_DAY_TZ,
  formatDateInTimeZone,
  jubaTodayISO,
  jubaYesterdayISO,
} from './jubaDate'
import type { PharmacySummarySnap, PriorityVisitRef } from './buildEveningRollup'
import WeeklyFuelAdvanceButton from '@/modules/governance/WeeklyFuelAdvanceButton'

function submittedOnJubaDay(ts: string, dayISO: string): boolean {
  return formatDateInTimeZone(ts, CRM_FIELD_DAY_TZ) === dayISO
}

type Props = {
  variant: 'sr' | 'mr'
}

export default function MorningSetupWidget({ variant }: Props) {
  const qc = useQueryClient()
  const { profile } = useAuth()
  const uid = profile?.id
  const { data: employee } = useMyEmployee(uid)

  const today = jubaTodayISO()
  const yesterday = jubaYesterdayISO()

  const planQ = useQuery({
    queryKey: ['crm_daily_field_plan', uid, today],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_daily_field_plan')
        .select('*')
        .eq('profile_id', uid!)
        .eq('plan_date', today)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const assignedVehicleQ = useQuery({
    queryKey: ['fleet_vehicle_assigned', uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_vehicles')
        .select('id, label, last_odometer_km, last_service_km')
        .eq('assigned_profile_id', uid!)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const vehicleLogQ = useQuery({
    queryKey: ['vehicle_log_today', uid, today],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('vehicle_logs')
        .select('*')
        .eq('profile_id', uid!)
        .eq('plan_date', today)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })

  const candidatesQ = useQuery({
    queryKey: ['morning_setup_candidates', variant, uid, employee?.id],
    enabled: !!uid && !!employee?.id && employee.is_active === true,
    queryFn: async (): Promise<PriorityVisitRef[]> => {
      const empId = employee!.id
      const access = await supabase
        .from('crm_rep_facility_access')
        .select(
          `
          facility_id,
          crm_health_facilities ( id, name, territory_zone )
        `,
        )
        .eq('profile_id', uid!)

      if (access.error) throw access.error

      const list: PriorityVisitRef[] = []
      for (const row of access.data ?? []) {
        const fac = row.crm_health_facilities as {
          id: string
          name: string
          territory_zone: string | null
        } | null
        if (!fac?.id) continue
        list.push({
          kind: 'facility',
          id: fac.id,
          label: fac.name,
          subtitle: fac.territory_zone ?? undefined,
        })
      }

      if (variant === 'sr') {
        const { data: pharm, error } = await supabase
          .from('customers')
          .select('id, name, territory_zone')
          .eq('customer_type', 'pharmacy')
          .eq('assigned_sr_employee_id', empId)
          .is('deleted_at', null)
          .order('name')
          .limit(80)
        if (error) throw error
        for (const p of pharm ?? []) {
          list.push({
            kind: 'pharmacy',
            id: p.id,
            label: p.name,
            subtitle: p.territory_zone ?? undefined,
          })
        }
      } else {
        const { data: clin, error } = await supabase
          .from('customers')
          .select('id, name, territory_zone')
          .eq('customer_type', 'clinic')
          .eq('assigned_mr_employee_id', empId)
          .is('deleted_at', null)
          .order('name')
          .limit(80)
        if (error) throw error
        for (const c of clin ?? []) {
          list.push({
            kind: 'clinic',
            id: c.id,
            label: c.name,
            subtitle: c.territory_zone ?? undefined,
          })
        }
      }

      const seen = new Set<string>()
      return list.filter((x) => {
        const k = `${x.kind}:${x.id}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
    },
  })

  const alertsQ = useQuery({
    queryKey: ['morning_stock_alerts', uid, yesterday],
    enabled: !!uid,
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - 4)
      const { data, error } = await supabase
        .from('crm_pharmacy_smart_visits')
        .select('id, submitted_at, summary_snapshot')
        .eq('profile_id', uid!)
        .gte('submitted_at', since.toISOString())
        .order('submitted_at', { ascending: false })
      if (error) throw error
      const rows = (data ?? []).filter((r) => submittedOnJubaDay(r.submitted_at, yesterday))
      const stock = new Set<string>()
      const expiry: string[] = []
      for (const r of rows) {
        const s = r.summary_snapshot as PharmacySummarySnap | null
        const si = s?.stock_issues
        if (Array.isArray(si)) {
          for (const x of si) if (typeof x === 'string') stock.add(x)
        }
        const er = s?.expiry_risks
        if (Array.isArray(er)) {
          for (const row of er) {
            if (row && typeof row === 'object' && 'product' in row) {
              const o = row as { product?: string; risk?: string }
              expiry.push(`${o.product ?? 'SKU'} (${o.risk ?? 'risk'})`)
            }
          }
        }
      }
      return { stock: [...stock], expiry }
    },
  })

  const dueTodayQ = useQuery({
    queryKey: ['morning_followups_due', uid, today],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_doctor_smart_visits')
        .select(
          `
          id,
          follow_up_due_date,
          crm_health_facilities ( name ),
          crm_facility_doctors ( display_name )
        `,
        )
        .eq('profile_id', uid!)
        .eq('follow_up_due_date', today)
        .order('submitted_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map((r) => ({
        id: r.id as string,
        facility: (r.crm_health_facilities as { name?: string } | null)?.name ?? 'Facility',
        doctor: (r.crm_facility_doctors as { display_name?: string } | null)?.display_name ?? 'Doctor',
      }))
    },
  })

  const initialPriority = useMemo((): PriorityVisitRef[] => {
    const raw = planQ.data?.priority_visits
    if (!Array.isArray(raw)) return []
    return raw.filter((x): x is PriorityVisitRef =>
      !!x && typeof x === 'object' && !Array.isArray(x) && 'id' in x && 'kind' in x)
  }, [planQ.data?.priority_visits])

  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [goals, setGoals] = useState({ calls: 10, orders: 3, activations: 2 })
  const [odomInput, setOdomInput] = useState('')
  const lastHydratedPlanVersion = useRef<string>('')

  useEffect(() => {
    lastHydratedPlanVersion.current = ''
  }, [uid])

  useEffect(() => {
    const d = planQ.data
    if (!d?.id) return
    const ver = `${d.id}:${d.updated_at}`
    if (lastHydratedPlanVersion.current === ver) return
    lastHydratedPlanVersion.current = ver
    setGoals({
      calls: d.goal_calls ?? 10,
      orders: d.goal_orders ?? 3,
      activations: d.goal_activations ?? 2,
    })
    const sel = new Set<string>()
    for (const p of initialPriority) sel.add(`${p.kind}:${p.id}`)
    setPicked(sel)
  }, [planQ.data, initialPriority])

  useEffect(() => {
    const row = vehicleLogQ.data
    if (row?.odometer_reading == null) return
    setOdomInput(String(row.odometer_reading))
  }, [vehicleLogQ.data, vehicleLogQ.data?.id, vehicleLogQ.data?.odometer_reading])

  const toggle = (ref: PriorityVisitRef) => {
    const k = `${ref.kind}:${ref.id}`
    setPicked((prev) => {
      const n = new Set(prev)
      if (n.has(k)) n.delete(k)
      else if (n.size < 5) n.add(k)
      else toast.message('Maximum 5 priority visits.')
      return n
    })
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!uid) throw new Error('Not signed in.')
      const odomNum = parseFloat(odomInput.trim())
      if (!Number.isFinite(odomNum) || odomNum <= 0) {
        throw new Error('Enter today’s odometer reading (required to start the field day).')
      }
      const candidates = candidatesQ.data ?? []
      const priority_visits: PriorityVisitRef[] = []
      for (const k of picked) {
        const idx = k.indexOf(':')
        const kind = k.slice(0, idx) as PriorityVisitRef['kind']
        const id = k.slice(idx + 1)
        const hit = candidates.find((c) => c.kind === kind && c.id === id)
        if (hit) priority_visits.push(hit)
      }

      const vehicleId = assignedVehicleQ.data?.id ?? null
      const { error: ev } = await supabase.from('vehicle_logs').upsert(
        {
          profile_id: uid,
          plan_date: today,
          vehicle_id: vehicleId,
          odometer_reading: odomNum,
          logged_at: new Date().toISOString(),
        },
        { onConflict: 'profile_id,plan_date' },
      )
      if (ev) throw ev

      const { error: e0 } = await supabase.from('field_start_day_logs').upsert(
        {
          profile_id: uid,
          plan_date: today,
          vehicle_id: vehicleId,
          odometer_reading: odomNum,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'profile_id,plan_date' },
      )
      if (e0) throw e0

      if (vehicleId) {
        const { error: e1 } = await supabase
          .from('fleet_vehicles')
          .update({ last_odometer_km: odomNum, updated_at: new Date().toISOString() })
          .eq('id', vehicleId)
        if (e1) throw e1
      }

      const row = {
        profile_id: uid,
        plan_date: today,
        priority_visits: priority_visits as unknown as Json,
        goal_calls: Math.min(40, Math.max(0, Math.round(goals.calls))),
        goal_orders: Math.min(50, Math.max(0, Math.round(goals.orders))),
        goal_activations: Math.min(30, Math.max(0, Math.round(goals.activations))),
      }
      const { error } = await supabase.from('crm_daily_field_plan').upsert(row, {
        onConflict: 'profile_id,plan_date',
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Morning plan saved.')
      void qc.invalidateQueries({ queryKey: ['crm_daily_field_plan'] })
      void qc.invalidateQueries({ queryKey: ['vehicle_log_today'] })
      void qc.invalidateQueries({ queryKey: ['field_start_day_log'] })
      void qc.invalidateQueries({ queryKey: ['fleet_vehicle_assigned'] })
      void qc.invalidateQueries({ queryKey: ['fleet_vehicles_mine'] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (!uid) return null
  if (!employee || !employee.is_active) {
    return (
      <section className="rounded-2xl border border-dashed border-border bg-muted/15 p-5 text-sm text-muted-foreground">
        Link an active payroll employee to unlock the morning setup route board.
      </section>
    )
  }

  const candidates = candidatesQ.data ?? []

  const assignedVehicle = assignedVehicleQ.data
  const odomNum = parseFloat(odomInput.trim())
  const odomValid = Number.isFinite(odomNum) && odomNum > 0
  const serviceDueSoon =
    assignedVehicle?.last_service_km != null &&
    odomValid &&
    odomNum - Number(assignedVehicle.last_service_km) > 4500

  return (
    <section
      className={cn(
        'rounded-2xl border border-amber-500/25 bg-gradient-to-br from-amber-50/50 via-card to-sky-50/30',
        'dark:from-amber-950/20 dark:to-card shadow-[0_0_36px_-12px_rgba(251,191,36,0.4)] overflow-hidden',
      )}
    >
      <div className="border-b border-amber-500/15 bg-muted/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sunrise className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight">Morning setup</h2>
            <p className="text-[11px] text-muted-foreground truncate">
              Operating day {today} ({CRM_FIELD_DAY_TZ.replace('_', ' ')})
            </p>
          </div>
        </div>
        <Link
          to="/crm/evening-rollup"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline shrink-0"
        >
          <Moon className="w-3.5 h-3.5" aria-hidden />
          Evening rollup
        </Link>
      </div>

      <div className="p-4 sm:p-5 grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-muted-foreground" aria-hidden />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Top 5 priority visits today
            </h3>
            {candidatesQ.isLoading ? <Spinner size="sm" /> : null}
          </div>
          {candidatesQ.error ? (
            <p className="text-xs text-destructive">{getErrorMessage(candidatesQ.error)}</p>
          ) : (
            <ul className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
              {candidates.map((c) => {
                const k = `${c.kind}:${c.id}`
                const on = picked.has(k)
                return (
                  <li key={k}>
                    <button
                      type="button"
                      onClick={() => toggle(c)}
                      className={cn(
                        'w-full text-left rounded-xl border px-3 py-2 text-sm transition-colors',
                        on
                          ? 'border-amber-500/55 bg-amber-500/10 font-medium'
                          : 'border-border/80 bg-card/60 hover:bg-muted/40',
                      )}
                    >
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground mr-2">
                        {c.kind}
                      </span>
                      {c.label}
                      {c.subtitle ? (
                        <span className="block text-[11px] text-muted-foreground mt-0.5">{c.subtitle}</span>
                      ) : null}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <p className="text-[11px] text-muted-foreground">{picked.size}/5 selected</p>

          <div className="rounded-xl border border-amber-600/30 bg-amber-500/5 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <Label className="text-[11px] font-semibold text-foreground">
                Odometer today <span className="text-destructive">*</span>
              </Label>
              {vehicleLogQ.isLoading ? <Spinner size="sm" /> : null}
            </div>
            {assignedVehicle ? (
              <p className="text-[10px] text-muted-foreground">
                Linked vehicle: <span className="font-medium text-foreground">{assignedVehicle.label}</span>
                {assignedVehicle.last_service_km != null ?
                  <> · Last service recorded at {Number(assignedVehicle.last_service_km).toLocaleString()} km</>
                : null}
              </p>
            ) : (
              <p className="text-[10px] text-muted-foreground">
                No fleet vehicle assigned — odometer still required for territory accountability.
              </p>
            )}
            <Input
              inputMode="decimal"
              placeholder="Current reading (km)"
              value={odomInput}
              onChange={(e) => setOdomInput(e.target.value)}
              className={cn(!odomValid && odomInput.length > 0 && 'border-amber-600/60')}
            />
            {serviceDueSoon ? (
              <div
                className="rounded-lg border border-amber-500/50 bg-amber-400/15 px-2 py-1.5 text-[11px] text-amber-950 dark:text-amber-100"
                role="status"
              >
                <strong>Service due soon:</strong> you are over 4,500 km since the last service odometer — book
                maintenance and tell your manager.
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px]">Calls goal</Label>
              <Input
                type="number"
                min={0}
                max={40}
                value={goals.calls}
                onChange={(e) => setGoals((g) => ({ ...g, calls: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Orders goal</Label>
              <Input
                type="number"
                min={0}
                max={50}
                value={goals.orders}
                onChange={(e) => setGoals((g) => ({ ...g, orders: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px]">Activations</Label>
              <Input
                type="number"
                min={0}
                max={30}
                value={goals.activations}
                onChange={(e) => setGoals((g) => ({ ...g, activations: Number(e.target.value) }))}
              />
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            disabled={save.isPending || picked.size === 0 || !odomValid}
            onClick={() => save.mutate()}
          >
            {save.isPending ? 'Saving…' : 'Save morning plan'}
          </Button>
          <WeeklyFuelAdvanceButton />
        </div>

        <div className="space-y-5">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Stock alerts from yesterday
            </h3>
            {alertsQ.isLoading ? (
              <Spinner size="sm" />
            ) : (
              <div className="rounded-xl border border-border bg-card/70 p-3 text-sm space-y-2">
                {alertsQ.data?.stock.length ? (
                  <div>
                    <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300 mb-1">Out of stock signals</p>
                    <ul className="list-disc pl-4 text-xs text-muted-foreground space-y-0.5">
                      {alertsQ.data.stock.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No OOS flags from your pharmacy audits yesterday.</p>
                )}
                {alertsQ.data?.expiry.length ? (
                  <div>
                    <p className="text-[11px] font-medium text-amber-800 dark:text-amber-200 mb-1">Expiry risks</p>
                    <ul className="list-disc pl-4 text-xs text-muted-foreground space-y-0.5">
                      {alertsQ.data.expiry.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Follow-ups due today
            </h3>
            {dueTodayQ.isLoading ? (
              <Spinner size="sm" />
            ) : dueTodayQ.data?.length ? (
              <ul className="space-y-2 text-sm">
                {dueTodayQ.data.map((r) => (
                  <li key={r.id} className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2">
                    <p className="font-medium">{r.doctor}</p>
                    <p className="text-xs text-muted-foreground">{r.facility}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border px-3 py-2">
                No doctor follow-ups due today from your smart visit cadence.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
