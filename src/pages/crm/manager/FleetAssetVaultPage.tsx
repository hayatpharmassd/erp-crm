import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Camera, Shield } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'
import Spinner from '@/components/ui/Spinner'
import { useManagerTeamRepIds } from '@/modules/governance/useManagerTeamRepIds'
import type { TablesUpdate } from '@/types/database'

const KIND_LABEL: Record<string, string> = {
  insurance: 'Insurance',
  sticker: 'Road sticker',
  fire_extinguisher: 'Fire extinguisher',
}

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  let bin = ''
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin)
}

type AssetRow = {
  id: string
  vehicle_id: string
  asset_kind: string
  expiry_date: string
  label: string | null
  vehicle?: { label: string } | null
}

export default function FleetAssetVaultPage() {
  const qc = useQueryClient()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)

  const teamQ = useManagerTeamRepIds(profile?.id, effectiveRole)
  const teamIds = teamQ.data ?? []
  const teamKey = [...teamIds].sort().join(',')

  const fleetVaultQ = useQuery({
    queryKey: ['fleet_asset_vault_bundle', teamKey],
    enabled: allowed && teamIds.length > 0,
    queryFn: async () => {
      const { data: vehicles, error: ev } = await supabase
        .from('fleet_vehicles')
        .select('id, label')
        .in('assigned_profile_id', teamIds)
      if (ev) throw ev
      const vlist = vehicles ?? []
      const vids = vlist.map((v) => v.id)
      if (vids.length === 0) return { vehicles: vlist, assets: [] as AssetRow[] }
      const { data: assets, error: ea } = await supabase
        .from('fleet_assets')
        .select('id, vehicle_id, asset_kind, expiry_date, label, vehicle:fleet_vehicles(label)')
        .in('vehicle_id', vids)
        .order('expiry_date')
      if (ea) throw ea
      return { vehicles: vlist, assets: (assets ?? []) as AssetRow[] }
    },
  })

  const vehicles = fleetVaultQ.data?.vehicles ?? []
  const assets = fleetVaultQ.data?.assets ?? []

  const [newVehicle, setNewVehicle] = useState('')
  const [newKind, setNewKind] = useState<'insurance' | 'sticker' | 'fire_extinguisher'>('insurance')
  const [newExpiry, setNewExpiry] = useState('')

  const createAssetM = useMutation({
    mutationFn: async () => {
      if (!newVehicle || !newExpiry) throw new Error('Vehicle and expiry are required.')
      const ins = newKind === 'insurance' ? newExpiry : null
      const stk = newKind === 'sticker' ? newExpiry : null
      const fire = newKind === 'fire_extinguisher' ? newExpiry : null
      const { error } = await supabase.from('fleet_assets').insert({
        vehicle_id: newVehicle,
        asset_kind: newKind,
        expiry_date: newExpiry,
        label: KIND_LABEL[newKind],
        insurance_expiry: ins,
        sticker_expiry: stk,
        fire_extinguisher_expiry: fire,
      })
      if (error) throw error
      if (newKind === 'fire_extinguisher') {
        await supabase
          .from('fleet_vehicles')
          .update({ fire_extinguisher_expiry: newExpiry, updated_at: new Date().toISOString() })
          .eq('id', newVehicle)
      }
    },
    onSuccess: () => {
      toast.success('Asset registered.')
      void qc.invalidateQueries({ queryKey: ['fleet_asset_vault_bundle'] })
      setNewExpiry('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const auditM = useMutation({
    mutationFn: async (p: { assetId: string; file: File; newExpiry: string; note: string }) => {
      if (!user?.id) throw new Error('Sign in required.')
      const row = assets.find((a) => a.id === p.assetId)
      const kind = row?.asset_kind
      const vehicleId = row?.vehicle_id
      const b64 = await fileToBase64(p.file)
      const { error: e1 } = await supabase.from('fleet_asset_audits').insert({
        fleet_asset_id: p.assetId,
        manager_profile_id: user.id,
        photo_base64: b64,
        new_expiry_date: p.newExpiry,
        note: p.note.trim() || null,
      })
      if (e1) throw e1
      const upd: TablesUpdate<'fleet_assets'> = {
        expiry_date: p.newExpiry,
        updated_at: new Date().toISOString(),
      }
      if (kind === 'insurance') upd.insurance_expiry = p.newExpiry
      if (kind === 'sticker') upd.sticker_expiry = p.newExpiry
      if (kind === 'fire_extinguisher') upd.fire_extinguisher_expiry = p.newExpiry
      const { error: e2 } = await supabase.from('fleet_assets').update(upd).eq('id', p.assetId)
      if (e2) throw e2
      if (vehicleId && kind === 'fire_extinguisher') {
        const { error: e3 } = await supabase
          .from('fleet_vehicles')
          .update({ fire_extinguisher_expiry: p.newExpiry, updated_at: new Date().toISOString() })
          .eq('id', vehicleId)
        if (e3) throw e3
      }
    },
    onSuccess: () => {
      toast.success('Audit saved — expiry clock reset.')
      void qc.invalidateQueries({ queryKey: ['fleet_asset_vault_bundle'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const [auditAsset, setAuditAsset] = useState('')
  const [auditFile, setAuditFile] = useState<File | null>(null)
  const [auditExpiry, setAuditExpiry] = useState('')
  const [auditNote, setAuditNote] = useState('')

  if (!allowed || !user?.id) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-4xl">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Fleet · Photo audit"
          title="Asset vault"
          subtitle="Upload evidence (sticker photo, receipt scan) to reset the expiry clock for insurance, stickers, and fire extinguishers."
        >
          <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
            ← CRM home
          </Link>

          {teamIds.length === 0 ? (
            <p className="text-sm text-zinc-400">No reps on your roster.</p>
          ) : teamQ.isLoading || fleetVaultQ.isLoading ? (
            <Spinner size="md" />
          ) : (
            <>
              <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-4 space-y-3">
                <p className="text-xs font-semibold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-sky-400" aria-hidden />
                  Register asset (once per vehicle & kind)
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label className="text-zinc-400 text-xs">Vehicle</Label>
                    <Select value={newVehicle || '__'} onValueChange={(v) => setNewVehicle(v === '__' ? '' : v)}>
                      <SelectTrigger className="bg-black/40 border-white/10 text-white">
                        <SelectValue placeholder="Select" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__">Select…</SelectItem>
                        {vehicles.map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            {v.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-zinc-400 text-xs">Kind</Label>
                    <Select value={newKind} onValueChange={(v) => setNewKind(v as typeof newKind)}>
                      <SelectTrigger className="bg-black/40 border-white/10 text-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="insurance">Insurance</SelectItem>
                        <SelectItem value="sticker">Sticker</SelectItem>
                        <SelectItem value="fire_extinguisher">Fire extinguisher</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-zinc-400 text-xs">Initial expiry</Label>
                    <Input type="date" value={newExpiry} onChange={(e) => setNewExpiry(e.target.value)} className="bg-black/40 border-white/10 text-white" />
                  </div>
                </div>
                <Button type="button" size="sm" disabled={createAssetM.isPending} onClick={() => createAssetM.mutate()}>
                  Create asset row
                </Button>
              </div>

              <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-4 space-y-4">
                <p className="text-xs font-semibold text-white flex items-center gap-2">
                  <Camera className="w-4 h-4 text-amber-400" aria-hidden />
                  Audit & reset expiry
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label className="text-zinc-400 text-xs">Asset</Label>
                    <Select value={auditAsset || '__'} onValueChange={(v) => setAuditAsset(v === '__' ? '' : v)}>
                      <SelectTrigger className="bg-black/40 border-white/10 text-white">
                        <SelectValue placeholder="Select asset" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__">Select…</SelectItem>
                        {assets.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {(a.vehicle as { label?: string } | null)?.label ?? 'Vehicle'} · {KIND_LABEL[a.asset_kind] ?? a.asset_kind} · exp {a.expiry_date}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-zinc-400 text-xs">New expiry</Label>
                    <Input type="date" value={auditExpiry} onChange={(e) => setAuditExpiry(e.target.value)} className="bg-black/40 border-white/10 text-white" />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-zinc-400 text-xs">Photo evidence (image)</Label>
                  <Input
                    type="file"
                    accept="image/*"
                    className="text-xs text-zinc-300"
                    onChange={(e) => setAuditFile(e.target.files?.[0] ?? null)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-zinc-400 text-xs">Note</Label>
                  <Textarea value={auditNote} onChange={(e) => setAuditNote(e.target.value)} className="bg-black/40 border-white/10 text-white text-sm min-h-[60px]" />
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={auditM.isPending || !auditAsset || !auditFile || !auditExpiry}
                  onClick={() => {
                    if (!auditFile) return
                    auditM.mutate({ assetId: auditAsset, file: auditFile, newExpiry: auditExpiry, note: auditNote })
                    setAuditFile(null)
                    setAuditNote('')
                  }}
                >
                  {auditM.isPending ? 'Saving…' : 'Submit audit'}
                </Button>
              </div>

              <ul className="text-xs text-zinc-400 space-y-1">
                {assets.map((a) => (
                  <li key={a.id}>
                    {(a.vehicle as { label?: string } | null)?.label} · {KIND_LABEL[a.asset_kind]} · expires {a.expiry_date}
                  </li>
                ))}
              </ul>
            </>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
