import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Fuel } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import Spinner from '@/components/ui/Spinner'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { AppRole } from '@/types'
import type { Database } from '@/types/database'
import { fuelIncludedInSalary } from '@/modules/governance/fuelPayout'

type FleetRow = Database['public']['Tables']['fleet_vehicles']['Row']

export default function RepFuelVoucherPage() {
  const qc = useQueryClient()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed =
    effectiveRole === 'sales_representative' ||
    effectiveRole === 'marketing_representative' ||
    effectiveRole === 'admin' ||
    effectiveRole === 'ceo'

  const vehiclesQ = useQuery({
    queryKey: ['fleet_vehicles_mine', user?.id],
    enabled: allowed && !!user?.id,
    queryFn: async () => {
      let q = supabase.from('fleet_vehicles').select('*').order('label')
      if (effectiveRole !== 'admin' && effectiveRole !== 'ceo') {
        q = q.eq('assigned_profile_id', user!.id)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as FleetRow[]
    },
  })

  const historyQ = useQuery({
    queryKey: ['fleet_fuel_history', user?.id],
    enabled: allowed && !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_fuel_authorizations')
        .select('*, vehicle:fleet_vehicles(label, country_code)')
        .eq('profile_id', user!.id)
        .order('created_at', { ascending: false })
        .limit(25)
      if (error) throw error
      return data ?? []
    },
  })

  const [vehicleId, setVehicleId] = useState('')
  const [odo, setOdo] = useState('')

  const requestM = useMutation({
    mutationFn: async () => {
      if (!vehicleId) throw new Error('Select a vehicle.')
      const km = Number(odo)
      if (!Number.isFinite(km) || km <= 0) throw new Error('Enter current odometer (km).')
      const { data, error } = await supabase.rpc('fleet_request_fuel_authorization', {
        p_vehicle_id: vehicleId,
        p_odometer_km: km,
      })
      if (error) throw error
      return data as { ok?: boolean; reason?: string; fuel_auth_code?: string; visit_count?: number; delta_km?: number }
    },
    onSuccess: (data) => {
      if (data?.ok && data.fuel_auth_code) {
        toast.success(`Fuel auth code: ${data.fuel_auth_code}`)
      } else {
        toast.error(data?.reason ?? 'Fuel code not issued')
      }
      void qc.invalidateQueries({ queryKey: ['fleet_fuel_history'] })
      void qc.invalidateQueries({ queryKey: ['fleet_vehicles_mine'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!allowed || !user?.id) return <Navigate to="/" replace />

  const repFuelHidden =
    (effectiveRole === 'sales_representative' || effectiveRole === 'marketing_representative') &&
    fuelIncludedInSalary(profile)

  if (repFuelHidden) {
    return (
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Fuel className="w-6 h-6" aria-hidden />
            Fuel
          </h1>
          <p className="text-sm text-muted-foreground mt-2 rounded-lg border border-dashed border-border bg-muted/30 p-4">
            Your contract includes fuel in salary — station voucher and weekly performance fuel tools are hidden.
          </p>
          <Link to="/" className="text-xs text-primary underline-offset-4 hover:underline mt-3 inline-block">
            ← Dashboard
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Fuel className="w-6 h-6" aria-hidden />
          Fuel voucher (integrity gate)
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          A unique fuel auth code is generated only when your trip distance (odometer delta) aligns with pharmacy +
          doctor smart visits logged since your last successful code — targeting ~25 km per visit with tolerance.
        </p>
        <Link to="/crm" className="text-xs text-primary underline-offset-4 hover:underline mt-2 inline-block">
          ← CRM home
        </Link>
      </div>

      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="space-y-1">
          <Label>Vehicle</Label>
          <Select value={vehicleId || '__'} onValueChange={(v) => setVehicleId(v === '__' ? '' : v)}>
            <SelectTrigger>
              <SelectValue placeholder="Select assigned vehicle" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__">Select…</SelectItem>
              {(vehiclesQ.data ?? []).map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {v.label} ({v.country_code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Current odometer (km)</Label>
          <Input inputMode="decimal" value={odo} onChange={(e) => setOdo(e.target.value)} placeholder="Reading today" />
        </div>
        <Button type="button" disabled={requestM.isPending || vehiclesQ.isLoading} onClick={() => requestM.mutate()}>
          {requestM.isPending ? 'Checking…' : 'Request fuel code'}
        </Button>
      </div>

      <div>
        <p className="text-sm font-medium mb-2">Recent attempts</p>
        {historyQ.isLoading ? (
          <Spinner size="sm" />
        ) : (
          <ul className="text-sm space-y-2 border border-border rounded-lg divide-y">
            {(historyQ.data ?? []).map((row: Record<string, unknown>) => (
              <li key={String(row.id)} className="p-3 flex flex-wrap justify-between gap-2">
                <span className="text-muted-foreground">
                  {(row.vehicle as { label?: string } | null)?.label ?? 'Vehicle'}
                </span>
                <span className="font-mono text-xs">
                  {row.fuel_auth_code ? String(row.fuel_auth_code) : '—'}
                </span>
                <span className="text-xs w-full text-muted-foreground">
                  {row.mileage_visit_match ? 'Issued' : 'Denied'}
                  {row.rejection_reason ? ` · ${String(row.rejection_reason)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
