import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Building2, Link2, Plus, Trash2, UserCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import ConfirmModal from '@/components/ui/ConfirmModal'
import Spinner from '@/components/ui/Spinner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import type { Database } from '@/types/database'
import { cn } from '@/lib/utils'

type FacilityRow = Database['public']['Tables']['crm_health_facilities']['Row']
type Segment = Database['public']['Enums']['crm_territory_segment']

type CustomerMini = { id: string; name: string }
type RepMini = { id: string; full_name: string | null; email: string | null; app_role: string }

function FacilityDetailWorkspace({
  facility,
  pharmacies,
  clinics,
  reps,
  qc,
  onRequestDelete,
}: {
  facility: FacilityRow
  pharmacies: CustomerMini[]
  clinics: CustomerMini[]
  reps: RepMini[]
  qc: QueryClient
  onRequestDelete: () => void
}) {
  const facilityId = facility.id
  const [editName, setEditName] = useState(facility.name)
  const [editZone, setEditZone] = useState(facility.territory_zone ?? '')
  const [editSegment, setEditSegment] = useState<Segment>(facility.territory_segment)
  const [editNotes, setEditNotes] = useState(facility.notes ?? '')
  const [editLat, setEditLat] = useState(() =>
    facility.latitude != null ? String(facility.latitude) : '',
  )
  const [editLon, setEditLon] = useState(() =>
    facility.longitude != null ? String(facility.longitude) : '',
  )
  const [showLinkPharmacy, setShowLinkPharmacy] = useState(false)
  const [showDoctor, setShowDoctor] = useState(false)
  const [pickPharmacyId, setPickPharmacyId] = useState('')
  const [doctorName, setDoctorName] = useState('')
  const [doctorSpecialty, setDoctorSpecialty] = useState('')
  const [doctorSegment, setDoctorSegment] = useState<Segment>('C')
  const [doctorClinicId, setDoctorClinicId] = useState<string>('')

  const pharmLinksQ = useQuery({
    queryKey: ['crm_facility_pharmacies', facilityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_facility_pharmacies')
        .select('pharmacy_customer_id, sort_order, customers(name)')
        .eq('facility_id', facilityId)
        .order('sort_order')
      if (error) throw error
      return data ?? []
    },
  })

  const doctorsQ = useQuery({
    queryKey: ['crm_facility_doctors', facilityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_facility_doctors')
        .select('*')
        .eq('facility_id', facilityId)
        .order('display_name')
      if (error) throw error
      return data ?? []
    },
  })

  const accessQ = useQuery({
    queryKey: ['crm_rep_facility_access', facilityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_rep_facility_access')
        .select('profile_id')
        .eq('facility_id', facilityId)
      if (error) throw error
      return new Set((data ?? []).map((r) => r.profile_id))
    },
  })

  useEffect(() => {
    setEditLat(facility.latitude != null ? String(facility.latitude) : '')
    setEditLon(facility.longitude != null ? String(facility.longitude) : '')
  }, [facility.latitude, facility.longitude])

  const updateFacility = useMutation({
    mutationFn: async () => {
      const latRaw = editLat.trim()
      const lonRaw = editLon.trim()
      const latitude = latRaw === '' ? null : Number(latRaw)
      const longitude = lonRaw === '' ? null : Number(lonRaw)
      if (latitude !== null && Number.isNaN(latitude)) throw new Error('Latitude must be a number.')
      if (longitude !== null && Number.isNaN(longitude)) throw new Error('Longitude must be a number.')

      const { error } = await supabase
        .from('crm_health_facilities')
        .update({
          name: editName.trim(),
          territory_zone: editZone.trim() || null,
          territory_segment: editSegment,
          notes: editNotes.trim() || null,
          latitude,
          longitude,
        })
        .eq('id', facilityId)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_health_facilities_admin'] })
      toast.success('Facility saved.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const linkPharmacy = useMutation({
    mutationFn: async () => {
      if (!pickPharmacyId) return
      const rows = pharmLinksQ.data ?? []
      const maxSort = rows.reduce((m, r) => Math.max(m, r.sort_order ?? 0), 0)
      const { error } = await supabase.from('crm_facility_pharmacies').insert({
        facility_id: facilityId,
        pharmacy_customer_id: pickPharmacyId,
        sort_order: maxSort + 1,
      })
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_facility_pharmacies', facilityId] })
      setShowLinkPharmacy(false)
      setPickPharmacyId('')
      toast.success('Pharmacy linked.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const unlinkPharmacy = useMutation({
    mutationFn: async (pharmacy_customer_id: string) => {
      const { error } = await supabase
        .from('crm_facility_pharmacies')
        .delete()
        .eq('facility_id', facilityId)
        .eq('pharmacy_customer_id', pharmacy_customer_id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_facility_pharmacies', facilityId] })
      toast.success('Pharmacy unlinked.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const insertDoctor = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('crm_facility_doctors').insert({
        facility_id: facilityId,
        display_name: doctorName.trim(),
        specialty: doctorSpecialty.trim() || null,
        territory_segment: doctorSegment,
        clinic_customer_id: doctorClinicId && doctorClinicId !== '__none__' ? doctorClinicId : null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_facility_doctors', facilityId] })
      setShowDoctor(false)
      setDoctorName('')
      setDoctorSpecialty('')
      toast.success('Doctor added.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteDoctor = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('crm_facility_doctors').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_facility_doctors', facilityId] })
      toast.success('Doctor removed.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const toggleRep = useMutation({
    mutationFn: async ({ profile_id, assign }: { profile_id: string; assign: boolean }) => {
      if (assign) {
        const { error } = await supabase.from('crm_rep_facility_access').insert({
          profile_id,
          facility_id: facilityId,
        })
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('crm_rep_facility_access')
          .delete()
          .eq('facility_id', facilityId)
          .eq('profile_id', profile_id)
        if (error) throw error
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_rep_facility_access', facilityId] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const linkedPharmIds = new Set((pharmLinksQ.data ?? []).map((r) => r.pharmacy_customer_id))
  const pharmacyChoices = pharmacies.filter((p) => !linkedPharmIds.has(p.id))

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-white">{facility.name}</h3>
          <p className="text-xs text-zinc-500 mt-1">Facility ID · {facilityId}</p>
        </div>
        <Button variant="destructive" size="sm" className="h-8" onClick={onRequestDelete}>
          <Trash2 className="w-3.5 h-3.5 mr-1" />
          Delete site
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label className="text-zinc-300">Name</Label>
          <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="bg-black/40 border-white/10" />
        </div>
        <div className="space-y-2">
          <Label className="text-zinc-300">Territory zone</Label>
          <Input value={editZone} onChange={(e) => setEditZone(e.target.value)} className="bg-black/40 border-white/10" />
        </div>
        <div className="space-y-2">
          <Label className="text-zinc-300">Priority tier</Label>
          <Select value={editSegment} onValueChange={(v) => setEditSegment(v as Segment)}>
            <SelectTrigger className="bg-black/40 border-white/10 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="A">A — Core</SelectItem>
              <SelectItem value="B">B — Growth</SelectItem>
              <SelectItem value="C">C — Strategic</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="text-zinc-300">Latitude (WGS84)</Label>
          <Input
            value={editLat}
            onChange={(e) => setEditLat(e.target.value)}
            placeholder="e.g. 4.8594"
            className="bg-black/40 border-white/10 font-mono text-sm"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-zinc-300">Longitude (WGS84)</Label>
          <Input
            value={editLon}
            onChange={(e) => setEditLon(e.target.value)}
            placeholder="e.g. 31.5713"
            className="bg-black/40 border-white/10 font-mono text-sm"
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <Label className="text-zinc-300">Notes</Label>
          <Textarea
            value={editNotes}
            onChange={(e) => setEditNotes(e.target.value)}
            rows={2}
            className="bg-black/40 border-white/10"
          />
        </div>
      </div>
      <Button size="sm" onClick={() => updateFacility.mutate()} disabled={!editName.trim() || updateFacility.isPending}>
        Save facility
      </Button>

      <div className="border-t border-white/[0.07] pt-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Pharmacies</p>
          <Button size="sm" variant="secondary" className="h-8" onClick={() => setShowLinkPharmacy(true)}>
            <Link2 className="w-3.5 h-3.5 mr-1" />
            Link pharmacy
          </Button>
        </div>
        <div className="rounded-xl border border-white/[0.07] divide-y divide-white/[0.06]">
          {(pharmLinksQ.data ?? []).map((row) => {
            const name = (row.customers as { name?: string } | null)?.name ?? 'Pharmacy'
            return (
              <div key={row.pharmacy_customer_id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-sm text-zinc-200 truncate">{name}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-zinc-400 hover:text-red-300"
                  onClick={() => unlinkPharmacy.mutate(row.pharmacy_customer_id)}
                >
                  Remove
                </Button>
              </div>
            )
          })}
          {pharmLinksQ.data?.length === 0 ? (
            <p className="p-3 text-xs text-zinc-500">No pharmacies linked — required for SR visit validation.</p>
          ) : null}
        </div>
      </div>

      <div className="border-t border-white/[0.07] pt-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Doctors / HCP</p>
          <Button size="sm" variant="secondary" className="h-8" onClick={() => setShowDoctor(true)}>
            <Plus className="w-3.5 h-3.5 mr-1" />
            Add doctor
          </Button>
        </div>
        <div className="rounded-xl border border-white/[0.07] divide-y divide-white/[0.06]">
          {(doctorsQ.data ?? []).map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm text-zinc-100 truncate">{d.display_name}</p>
                <p className="text-[11px] text-zinc-500">
                  {d.specialty || 'Specialty TBD'} · Tier {d.territory_segment}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-zinc-400 hover:text-red-300 shrink-0"
                onClick={() => deleteDoctor.mutate(d.id)}
              >
                Remove
              </Button>
            </div>
          ))}
          {doctorsQ.data?.length === 0 ? (
            <p className="p-3 text-xs text-zinc-500">Add prescribers for MR detailing flows.</p>
          ) : null}
        </div>
      </div>

      <div className="border-t border-white/[0.07] pt-5 space-y-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Rep assignment</p>
        <p className="text-[11px] text-zinc-500">
          Only assigned reps may submit pharmacy / doctor smart visits at this facility (admins bypass in DB).
        </p>
        <div className="rounded-xl border border-white/[0.07] max-h-[260px] overflow-y-auto divide-y divide-white/[0.06]">
          {reps.map((r) => {
            const checked = accessQ.data?.has(r.id) ?? false
            return (
              <label key={r.id} className="flex items-center gap-3 px-3 py-2 hover:bg-white/[0.03] cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={toggleRep.isPending}
                  onChange={(e) => toggleRep.mutate({ profile_id: r.id, assign: e.target.checked })}
                  className="rounded border-white/20 bg-black/40"
                />
                <UserCircle2 className="w-4 h-4 text-zinc-400 shrink-0" />
                <span className="text-sm text-zinc-200 truncate">
                  {r.full_name || r.email}{' '}
                  <span className="text-zinc-500">({r.app_role.replace(/_/g, ' ')})</span>
                </span>
              </label>
            )
          })}
        </div>
      </div>

      <Dialog open={showLinkPharmacy} onOpenChange={setShowLinkPharmacy}>
        <DialogContent className="sm:max-w-md bg-zinc-950 border-white/10 text-zinc-100">
          <DialogHeader>
            <DialogTitle>Link pharmacy customer</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label>Pharmacy</Label>
            <Select value={pickPharmacyId || undefined} onValueChange={setPickPharmacyId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose pharmacy ledger row" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {pharmacyChoices.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowLinkPharmacy(false)}>
              Cancel
            </Button>
            <Button onClick={() => linkPharmacy.mutate()} disabled={!pickPharmacyId || linkPharmacy.isPending}>
              Link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showDoctor} onOpenChange={setShowDoctor}>
        <DialogContent className="sm:max-w-md bg-zinc-950 border-white/10 text-zinc-100">
          <DialogHeader>
            <DialogTitle>Add doctor</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Display name</Label>
              <Input value={doctorName} onChange={(e) => setDoctorName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Specialty</Label>
              <Input value={doctorSpecialty} onChange={(e) => setDoctorSpecialty(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Tier</Label>
              <Select value={doctorSegment} onValueChange={(v) => setDoctorSegment(v as Segment)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="A">A</SelectItem>
                  <SelectItem value="B">B</SelectItem>
                  <SelectItem value="C">C</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Optional clinic mirror</Label>
              <Select value={doctorClinicId || '__none__'} onValueChange={setDoctorClinicId}>
                <SelectTrigger>
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  <SelectItem value="__none__">None</SelectItem>
                  {clinics.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDoctor(false)}>
              Cancel
            </Button>
            <Button onClick={() => insertDoctor.mutate()} disabled={!doctorName.trim() || insertDoctor.isPending}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default function FacilityGraphAdminPage() {
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showNewFacility, setShowNewFacility] = useState(false)
  const [confirmDeleteFacility, setConfirmDeleteFacility] = useState<string | null>(null)

  const [newFacilityName, setNewFacilityName] = useState('')
  const [newFacilityZone, setNewFacilityZone] = useState('')
  const [newFacilitySegment, setNewFacilitySegment] = useState<Segment>('C')
  const [newFacilityNotes, setNewFacilityNotes] = useState('')

  const facilitiesQ = useQuery({
    queryKey: ['crm_health_facilities_admin'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_health_facilities')
        .select('*')
        .order('name', { ascending: true })
      if (error) throw error
      return (data ?? []) as FacilityRow[]
    },
  })

  const pharmaciesQ = useQuery({
    queryKey: ['customers_pharmacy'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('customers')
        .select('id, name')
        .eq('customer_type', 'pharmacy')
        .is('deleted_at', null)
        .order('name')
      if (error) throw error
      return (data ?? []) as CustomerMini[]
    },
  })

  const clinicsQ = useQuery({
    queryKey: ['customers_clinic'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('customers')
        .select('id, name')
        .eq('customer_type', 'clinic')
        .is('deleted_at', null)
        .order('name')
      if (error) throw error
      return (data ?? []) as CustomerMini[]
    },
  })

  const repsQ = useQuery({
    queryKey: ['profiles_field_reps'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, app_role')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
      if (error) throw error
      return (data ?? []) as RepMini[]
    },
  })

  const selectedFacility = useMemo(
    () => facilitiesQ.data?.find((f) => f.id === selectedId) ?? null,
    [facilitiesQ.data, selectedId],
  )

  const insertFacility = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from('crm_health_facilities')
        .insert({
          name: newFacilityName.trim(),
          territory_zone: newFacilityZone.trim() || null,
          territory_segment: newFacilitySegment,
          notes: newFacilityNotes.trim() || null,
        })
        .select('id')
        .single()
      if (error) throw error
      return data!.id as string
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ['crm_health_facilities_admin'] })
      setShowNewFacility(false)
      setNewFacilityName('')
      setNewFacilityZone('')
      setNewFacilityNotes('')
      setSelectedId(id)
      toast.success('Facility created.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteFacility = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('crm_health_facilities').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ['crm_health_facilities_admin'] })
      setConfirmDeleteFacility(null)
      if (selectedId === id) setSelectedId(null)
      toast.success('Facility removed.')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (effectiveRole !== 'admin' && effectiveRole !== 'ceo') {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Administration · Facility graph"
          title="Territory facility graph"
          subtitle="Define compound sites, attach pharmacy and clinic identities, then scope field reps so smart visits enforce the correct nested coverage model."
        >
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" size="sm" asChild>
              <Link to="/crm/admin/rep-assignments">Rep assignment matrix</Link>
            </Button>
          </div>
          {facilitiesQ.isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#6B7280]">Sites</p>
                  <Button size="sm" variant="secondary" className="h-8" onClick={() => setShowNewFacility(true)}>
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    New
                  </Button>
                </div>
                <div className="erp-card divide-y divide-[#E0E3E6] max-h-[520px] overflow-y-auto">
                  {(facilitiesQ.data ?? []).map((f) => (
                    <button
                      type="button"
                      key={f.id}
                      onClick={() => setSelectedId(f.id)}
                      className={cn(
                        'w-full text-left px-3 py-2.5 text-sm transition-colors hover:bg-[#F7F9FB]',
                        selectedId === f.id && 'bg-[#31C48D]/10',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#31C48D] shrink-0" />
                        <span className="font-medium text-[#1F2937] truncate">{f.name}</span>
                      </div>
                      <p className="text-[11px] text-[#6B7280] mt-0.5 truncate">
                        {f.territory_zone || 'No zone'} · Tier {f.territory_segment}
                      </p>
                    </button>
                  ))}
                  {facilitiesQ.data?.length === 0 ? (
                    <p className="p-4 text-xs text-[#6B7280]">No facilities yet — create one to begin.</p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-5">
                {!selectedFacility ? (
                  <p className="text-sm text-[#6B7280]">Select a facility to edit graph links and rep scope.</p>
                ) : (
                  <FacilityDetailWorkspace
                    key={`${selectedFacility.id}-${selectedFacility.updated_at}`}
                    facility={selectedFacility}
                    pharmacies={pharmaciesQ.data ?? []}
                    clinics={clinicsQ.data ?? []}
                    reps={repsQ.data ?? []}
                    qc={qc}
                    onRequestDelete={() => setConfirmDeleteFacility(selectedFacility.id)}
                  />
                )}
              </div>
            </div>
          )}
        </ChromeExecutiveShell>

        <Dialog open={showNewFacility} onOpenChange={setShowNewFacility}>
          <DialogContent className="sm:max-w-md bg-zinc-950 border-white/10 text-zinc-100">
            <DialogHeader>
              <DialogTitle>New health facility</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div className="space-y-1.5">
                <Label>Name</Label>
                <Input value={newFacilityName} onChange={(e) => setNewFacilityName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Territory zone</Label>
                <Input value={newFacilityZone} onChange={(e) => setNewFacilityZone(e.target.value)} placeholder="e.g. Juba Central" />
              </div>
              <div className="space-y-1.5">
                <Label>Tier</Label>
                <Select value={newFacilitySegment} onValueChange={(v) => setNewFacilitySegment(v as Segment)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="A">A</SelectItem>
                    <SelectItem value="B">B</SelectItem>
                    <SelectItem value="C">C</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Notes</Label>
                <Textarea value={newFacilityNotes} onChange={(e) => setNewFacilityNotes(e.target.value)} rows={2} />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowNewFacility(false)}>
                Cancel
              </Button>
              <Button onClick={() => insertFacility.mutate()} disabled={!newFacilityName.trim() || insertFacility.isPending}>
                Create
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {confirmDeleteFacility ? (
          <ConfirmModal
            title="Delete facility?"
            message="Linked pharmacies, doctors, and rep assignments will be removed. Smart visit history may block deletion if referenced — clear data first if needed."
            variant="danger"
            confirmLabel="Delete"
            onCancel={() => setConfirmDeleteFacility(null)}
            onConfirm={() => deleteFacility.mutate(confirmDeleteFacility)}
            isPending={deleteFacility.isPending}
          />
        ) : null}
      </div>
    </HifeCrmGate>
  )
}
