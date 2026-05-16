import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'

const KINDS = [
  { value: 'delayed_order', label: 'Delayed order' },
  { value: 'payment_collection', label: 'Payment / collection' },
  { value: 'competitor_threat', label: 'Competitor threat' },
] as const

export default function RepManagerFollowUpQuickForm() {
  const qc = useQueryClient()
  const { user, profile } = useAuth()
  const uid = user?.id
  const [facilityId, setFacilityId] = useState('')
  const [pharmacyId, setPharmacyId] = useState('')
  const [kind, setKind] = useState<(typeof KINDS)[number]['value']>('delayed_order')
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')

  const facilitiesQ = useQuery({
    queryKey: ['rep_followup_facilities', uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_rep_facility_access')
        .select('facility_id, crm_health_facilities(id,name)')
        .eq('profile_id', uid!)
      if (error) throw error
      return (data ?? []) as {
        facility_id: string
        crm_health_facilities: { id: string; name: string } | null
      }[]
    },
  })

  const pharmQ = useQuery({
    queryKey: ['rep_followup_pharmacies', facilityId],
    enabled: !!facilityId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_facility_pharmacies')
        .select('pharmacy_customer_id, customers(id,name)')
        .eq('facility_id', facilityId)
        .order('sort_order')
      if (error) throw error
      return (data ?? []) as {
        pharmacy_customer_id: string
        customers: { id: string; name: string } | null
      }[]
    },
  })

  const submit = useMutation({
    mutationFn: async () => {
      if (!uid || !facilityId) throw new Error('Pick a facility.')
      if (!title.trim()) throw new Error('Title is required.')
      const mgr = profile?.field_manager_profile_id ?? null
      const { error } = await supabase.from('crm_rep_manager_follow_ups').insert({
        profile_id: uid,
        manager_profile_id: mgr,
        facility_id: facilityId,
        pharmacy_customer_id: pharmacyId || null,
        kind,
        title: title.trim(),
        detail: detail.trim(),
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Flagged for your manager follow-up queue.')
      void qc.invalidateQueries({ queryKey: ['manager_follow_up_queue'] })
      setTitle('')
      setDetail('')
      setPharmacyId('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!uid) return null

  const facs = facilitiesQ.data ?? []

  return (
    <div className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-3">
      <p className="text-xs font-semibold text-white">Manager follow-up flag</p>
      <p className="text-[11px] text-white/55">
        Surfaces on your manager&apos;s priority queue — delayed orders, collections pressure, or competitor threats.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label className="text-[11px] text-white/65">Facility</Label>
          <select
            value={facilityId}
            onChange={(e) => {
              setFacilityId(e.target.value)
              setPharmacyId('')
            }}
            className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
          >
            <option value="">Select…</option>
            {facs.map((r) => (
              <option key={r.facility_id} value={r.facility_id} className="text-black">
                {r.crm_health_facilities?.name ?? r.facility_id.slice(0, 8)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] text-white/65">Pharmacy (optional)</Label>
          <select
            value={pharmacyId}
            onChange={(e) => setPharmacyId(e.target.value)}
            disabled={!facilityId}
            className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
          >
            <option value="">—</option>
            {(pharmQ.data ?? []).map((p) => (
              <option key={p.pharmacy_customer_id} value={p.pharmacy_customer_id} className="text-black">
                {p.customers?.name ?? p.pharmacy_customer_id.slice(0, 8)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-[11px] text-white/65">Type</Label>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as (typeof KINDS)[number]['value'])}
          className="w-full rounded-md border border-white/15 bg-black/40 px-2 py-2 text-sm text-white"
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value} className="text-black">
              {k.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <Label className="text-[11px] text-white/65">Title</Label>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Short headline for your manager"
          className="bg-black/40 border-white/15 text-white"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-[11px] text-white/65">Detail</Label>
        <Textarea
          rows={3}
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          className="bg-black/40 border-white/15 text-white text-sm"
        />
      </div>
      <Button type="button" size="sm" disabled={submit.isPending} onClick={() => submit.mutate()}>
        {submit.isPending ? 'Sending…' : 'Send to manager queue'}
      </Button>
    </div>
  )
}
