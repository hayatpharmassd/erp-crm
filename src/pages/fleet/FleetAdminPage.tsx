import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Snowflake, Truck } from 'lucide-react'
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
import { wholesaleDb } from '@/lib/wholesaleDb'
import { useAuth } from '@/hooks/useAuth'
import Spinner from '@/components/ui/Spinner'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { AppRole } from '@/types'
import type { Database } from '@/types/database'

type FleetRow = Database['public']['Tables']['fleet_vehicles']['Row'] & {
  is_refrigerated?: boolean
  last_calibration_date?: string | null
  data_logger_id?: string | null
}

export default function FleetAdminPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = effectiveRole === 'admin' || effectiveRole === 'ceo'

  const listQ = useQuery({
    queryKey: ['fleet_vehicles_admin'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('fleet_vehicles')
        .select('*, assignee:profiles!fleet_vehicles_assigned_profile_id_fkey(full_name, email)')
        .order('country_code')
        .order('label')
      if (error) throw error
      return (data ?? []) as (FleetRow & { assignee?: { full_name: string | null; email: string | null } | null })[]
    },
  })

  const repsQ = useQuery({
    queryKey: ['fleet_rep_picker'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
        .limit(300)
      if (error) throw error
      return data ?? []
    },
  })

  const [country, setCountry] = useState<'SS' | 'KE'>('SS')
  const [label, setLabel] = useState('')
  const [plate, setPlate] = useState('')
  const [assignId, setAssignId] = useState('')
  const [lastServiceKm, setLastServiceKm] = useState('')
  const [insurance, setInsurance] = useState('')
  const [sticker, setSticker] = useState('')
  const [fireEx, setFireEx] = useState('')
  const [odo, setOdo] = useState('')
  const [isRefrigerated, setIsRefrigerated] = useState(false)
  const [calibrationDate, setCalibrationDate] = useState('')
  const [dataLoggerId, setDataLoggerId] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)

  const insertM = useMutation({
    mutationFn: async () => {
      if (!label.trim()) throw new Error('Label is required.')
      const { error } = await wholesaleDb.from('fleet_vehicles').insert({
        country_code: country,
        label: label.trim(),
        plate: plate.trim() || null,
        assigned_profile_id: assignId || null,
        last_service_km: lastServiceKm ? Number(lastServiceKm) : null,
        insurance_expiry: insurance || null,
        sticker_expiry: sticker || null,
        fire_extinguisher_expiry: fireEx || null,
        last_odometer_km: odo ? Number(odo) : null,
        is_refrigerated: isRefrigerated,
        last_calibration_date: calibrationDate || null,
        data_logger_id: dataLoggerId.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Vehicle saved.')
      void qc.invalidateQueries({ queryKey: ['fleet_vehicles_admin'] })
      setLabel('')
      setPlate('')
      setAssignId('')
      setLastServiceKm('')
      setInsurance('')
      setSticker('')
      setFireEx('')
      setOdo('')
      setIsRefrigerated(false)
      setCalibrationDate('')
      setDataLoggerId('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const updateM = useMutation({
    mutationFn: async (row: FleetRow & { is_refrigerated?: boolean; last_calibration_date?: string | null; data_logger_id?: string | null }) => {
      const { error } = await wholesaleDb
        .from('fleet_vehicles')
        .update({
          is_refrigerated: row.is_refrigerated ?? false,
          last_calibration_date: row.last_calibration_date ?? null,
          data_logger_id: row.data_logger_id ?? null,
        })
        .eq('id', row.id)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Cold-chain qualification updated.')
      setEditingId(null)
      void qc.invalidateQueries({ queryKey: ['fleet_vehicles_admin'] })
      void qc.invalidateQueries({ queryKey: ['logistics_vehicles'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!allowed) return <Navigate to="/" replace />

  return (
    <div className="max-w-5xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Truck className="w-6 h-6" aria-hidden />
          Fleet registry (SS / KE)
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Track insurance, road stickers, and GDP cold-chain qualification (refrigerated vehicle + data logger calibration).
        </p>
        <Link to="/hr" className="text-xs text-primary underline-offset-4 hover:underline mt-2 inline-block">
          ← HR workspace
        </Link>
      </div>

      <div className="rounded-xl border border-border bg-card p-4 space-y-3 max-w-xl">
        <p className="text-sm font-medium">Add vehicle</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Country</Label>
            <Select value={country} onValueChange={(v) => setCountry(v as 'SS' | 'KE')}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="SS">South Sudan</SelectItem>
                <SelectItem value="KE">Kenya</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Assign rep (optional)</Label>
            <Select value={assignId || '__none'} onValueChange={(v) => setAssignId(v === '__none' ? '' : v)}>
              <SelectTrigger>
                <SelectValue placeholder="Unassigned" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="__none">Unassigned</SelectItem>
                {(repsQ.data ?? []).map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.full_name ?? r.email ?? r.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Label</Label>
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Hilux Juba-1" />
          </div>
          <div className="space-y-1">
            <Label>Plate</Label>
            <Input value={plate} onChange={(e) => setPlate(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Last service (odometer km)</Label>
            <Input inputMode="decimal" value={lastServiceKm} onChange={(e) => setLastServiceKm(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Baseline odometer (optional)</Label>
            <Input inputMode="decimal" value={odo} onChange={(e) => setOdo(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Insurance expiry</Label>
            <Input type="date" value={insurance} onChange={(e) => setInsurance(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Road sticker expiry</Label>
            <Input type="date" value={sticker} onChange={(e) => setSticker(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1 max-w-xs">
          <Label>Fire extinguisher due</Label>
          <Input type="date" value={fireEx} onChange={(e) => setFireEx(e.target.value)} />
        </div>
        <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3 space-y-3 max-w-xl">
          <p className="text-sm font-medium flex items-center gap-1 text-sky-900">
            <Snowflake className="w-4 h-4" />
            GDP cold-chain qualification
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isRefrigerated}
              onChange={(e) => setIsRefrigerated(e.target.checked)}
              className="rounded border-border"
            />
            Qualified for cold chain (2–8°C)
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Calibration date</Label>
              <Input
                type="date"
                value={calibrationDate}
                onChange={(e) => setCalibrationDate(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Data logger ID</Label>
              <Input
                value={dataLoggerId}
                onChange={(e) => setDataLoggerId(e.target.value)}
                placeholder="GDP-LOG-001"
              />
            </div>
          </div>
        </div>
        <Button type="button" disabled={insertM.isPending} onClick={() => insertM.mutate()}>
          Save vehicle
        </Button>
      </div>

      {listQ.isLoading ? (
        <Spinner size="md" />
      ) : (
        <div className="rounded-xl border border-border overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left">
                <th className="p-2">Label</th>
                <th className="p-2">CC</th>
                <th className="p-2">Rep</th>
                <th className="p-2">Insurance</th>
                <th className="p-2">Sticker</th>
                <th className="p-2">Fire ext.</th>
                <th className="p-2">Cold</th>
                <th className="p-2">Calibration</th>
                <th className="p-2">Logger</th>
                <th className="p-2">Last odo</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {(listQ.data ?? []).map((v) => (
                <tr key={v.id} className="border-b border-border/60">
                  <td className="p-2 font-medium">{v.label}</td>
                  <td className="p-2">{v.country_code}</td>
                  <td className="p-2 text-muted-foreground">{v.assignee?.full_name ?? '—'}</td>
                  <td className="p-2 tabular-nums">{v.insurance_expiry ?? '—'}</td>
                  <td className="p-2 tabular-nums">{v.sticker_expiry ?? '—'}</td>
                  <td className="p-2 tabular-nums">{v.fire_extinguisher_expiry ?? '—'}</td>
                  <td className="p-2 text-center">
                    {v.is_refrigerated ? <Snowflake className="w-4 h-4 text-sky-600 inline" /> : '—'}
                  </td>
                  <td className="p-2 tabular-nums text-xs">{v.last_calibration_date ?? '—'}</td>
                  <td className="p-2 text-xs">{v.data_logger_id ?? '—'}</td>
                  <td className="p-2 tabular-nums">{v.last_odometer_km ?? '—'}</td>
                  <td className="p-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setEditingId(editingId === v.id ? null : v.id)}
                    >
                      {editingId === v.id ? 'Close' : 'GDP'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editingId && listQ.data ? (
        <VehicleGdpEditPanel
          vehicle={listQ.data.find((v) => v.id === editingId)!}
          onClose={() => setEditingId(null)}
          onSave={(patch) => updateM.mutate({ ...listQ.data!.find((v) => v.id === editingId)!, ...patch })}
          saving={updateM.isPending}
        />
      ) : null}
    </div>
  )
}

function VehicleGdpEditPanel({
  vehicle,
  onClose,
  onSave,
  saving,
}: {
  vehicle: FleetRow
  onClose: () => void
  onSave: (patch: {
    is_refrigerated: boolean
    last_calibration_date: string | null
    data_logger_id: string | null
  }) => void
  saving: boolean
}) {
  const [cold, setCold] = useState(Boolean(vehicle.is_refrigerated))
  const [cal, setCal] = useState(vehicle.last_calibration_date ?? '')
  const [logger, setLogger] = useState(vehicle.data_logger_id ?? '')

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 max-w-xl space-y-3">
      <p className="font-medium flex items-center gap-1">
        <Snowflake className="w-4 h-4" />
        Edit GDP — {vehicle.label}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={cold} onChange={(e) => setCold(e.target.checked)} />
        Qualified for cold chain
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <Label>Calibration date</Label>
          <Input type="date" className="mt-1" value={cal} onChange={(e) => setCal(e.target.value)} />
        </div>
        <div>
          <Label>Data logger ID</Label>
          <Input className="mt-1" value={logger} onChange={(e) => setLogger(e.target.value)} />
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={saving}
          onClick={() =>
            onSave({
              is_refrigerated: cold,
              last_calibration_date: cal || null,
              data_logger_id: logger.trim() || null,
            })
          }
        >
          Save GDP fields
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
