import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Sprout, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
import { extractSeededProductMovement } from '@/modules/hife/manager/followUpQueue'
import type { AppRole } from '@/types'
import type { Database, Json } from '@/types/database'
import Spinner from '@/components/ui/Spinner'

type AgreementRow = Database['public']['Tables']['crm_facility_seeding_agreements']['Row'] & {
  crm_health_facilities: { name: string } | null
  products: { brand_name: string; generic_name: string | null } | null
}

export default function SeedingAgreementsTrackerPage() {
  const qc = useQueryClient()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const allowed = canManagerTransferFacilities(effectiveRole)

  const teamRepsQ = useQuery({
    queryKey: ['seeding_tracker_team', profile?.id, effectiveRole],
    enabled: allowed && !!profile?.id,
    queryFn: async () => {
      let q = supabase
        .from('profiles')
        .select('id')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
      if (effectiveRole === 'wholesale_manager' || effectiveRole === 'operations_manager') {
        q = q.eq('field_manager_profile_id', profile!.id)
      }
      const { data, error } = await q
      if (error) throw error
      return (data ?? []).map((r) => r.id)
    },
  })

  const facilityIdsQ = useQuery({
    queryKey: ['seeding_tracker_facilities', teamRepsQ.data?.join(',')],
    enabled: !!teamRepsQ.data?.length,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_rep_facility_access')
        .select('facility_id')
        .in('profile_id', teamRepsQ.data!)
      if (error) throw error
      return [...new Set((data ?? []).map((r) => r.facility_id))]
    },
  })

  const agreementsQ = useQuery({
    queryKey: ['crm_facility_seeding_agreements', facilityIdsQ.data?.join(',')],
    enabled: !!facilityIdsQ.data?.length,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_facility_seeding_agreements')
        .select('*, crm_health_facilities(name), products(brand_name, generic_name)')
        .in('facility_id', facilityIdsQ.data!)
        .order('updated_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as AgreementRow[]
    },
  })

  const productsQ = useQuery({
    queryKey: ['ltr_products_seeding_picker'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id, brand_name, generic_name')
        .eq('is_active', true)
        .is('deleted_at', null)
        .eq('is_ltr_exclusive', true)
        .order('brand_name')
      if (error) throw error
      return data ?? []
    },
  })

  const facilitiesListQ = useQuery({
    queryKey: ['seeding_facility_names', facilityIdsQ.data?.join(',')],
    enabled: !!facilityIdsQ.data?.length,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_health_facilities')
        .select('id, name')
        .in('id', facilityIdsQ.data!)
        .order('name')
      if (error) throw error
      return data ?? []
    },
  })

  const [pickFacility, setPickFacility] = useState('')
  const [pickProduct, setPickProduct] = useState('')

  const addMutation = useMutation({
    mutationFn: async () => {
      if (!pickFacility || !pickProduct) throw new Error('Select facility and product.')
      const { error } = await supabase.from('crm_facility_seeding_agreements').insert({
        facility_id: pickFacility,
        product_id: pickProduct,
        status: 'active',
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Seeding agreement recorded.')
      void qc.invalidateQueries({ queryKey: ['crm_facility_seeding_agreements'] })
      setPickProduct('')
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const delMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('crm_facility_seeding_agreements').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Removed.')
      void qc.invalidateQueries({ queryKey: ['crm_facility_seeding_agreements'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  if (!allowed || !user?.id) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  const teamIds = teamRepsQ.data ?? []
  const facIds = facilityIdsQ.data ?? []
  const agreements = agreementsQ.data ?? []

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Sales manager · Seeding"
          title="Seeding agreements tracker"
          subtitle="Register LTR seeding commitments by compound, then read stock movement from pharmacy smart-visit audits for those SKUs only."
        >
          <Link to="/crm" className="text-xs font-medium text-cyan-200/90 hover:text-cyan-100">
            ← CRM home
          </Link>

          {teamIds.length === 0 ? (
            <p className="text-sm text-zinc-400">No team reps linked — configure Field manager in Admin → Users.</p>
          ) : !facIds.length ? (
            <Spinner size="md" />
          ) : (
            <div className="grid gap-6 lg:grid-cols-5">
              <div className="lg:col-span-2 rounded-2xl border border-white/[0.08] bg-black/35 p-4 space-y-3">
                <p className="text-xs font-semibold text-white flex items-center gap-2">
                  <Sprout className="w-4 h-4 text-emerald-400" aria-hidden />
                  New agreement
                </p>
                <div className="space-y-1">
                  <Label className="text-zinc-400 text-xs">Facility</Label>
                  <Select value={pickFacility || '__'} onValueChange={(v) => setPickFacility(v === '__' ? '' : v)}>
                    <SelectTrigger className="bg-black/40 border-white/10 text-white">
                      <SelectValue placeholder="Select facility" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__">Select…</SelectItem>
                      {(facilitiesListQ.data ?? []).map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-zinc-400 text-xs">LTR product</Label>
                  <Select value={pickProduct || '__'} onValueChange={(v) => setPickProduct(v === '__' ? '' : v)}>
                    <SelectTrigger className="bg-black/40 border-white/10 text-white">
                      <SelectValue placeholder="Product" />
                    </SelectTrigger>
                    <SelectContent className="max-h-72">
                      <SelectItem value="__">Select…</SelectItem>
                      {(productsQ.data ?? []).map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.generic_name ? `${p.brand_name} (${p.generic_name})` : p.brand_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" disabled={addMutation.isPending} onClick={() => addMutation.mutate()}>
                  Add agreement
                </Button>
              </div>

              <div className="lg:col-span-3 space-y-4">
                {agreementsQ.isLoading ? (
                  <Spinner size="md" />
                ) : agreements.length === 0 ? (
                  <p className="text-sm text-zinc-500">No seeding agreements yet for your territory.</p>
                ) : (
                  agreements.map((a) => (
                    <AgreementMovementCard
                      key={a.id}
                      agreement={a}
                      onRemove={() => delMutation.mutate(a.id)}
                      removing={delMutation.isPending}
                    />
                  ))
                )}
              </div>
            </div>
          )}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}

function AgreementMovementCard({
  agreement,
  onRemove,
  removing,
}: {
  agreement: AgreementRow
  onRemove: () => void
  removing: boolean
}) {
  const visitsQ = useQuery({
    queryKey: ['seeding_movement', agreement.facility_id, agreement.product_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_pharmacy_smart_visits')
        .select('submitted_at, stock_audit, pharmacy_customer_id, customers(name)')
        .eq('facility_id', agreement.facility_id)
        .gte(
          'submitted_at',
          new Date(Date.now() - 120 * 86400000).toISOString(),
        )
        .order('submitted_at', { ascending: false })
        .limit(80)
      if (error) throw error
      return (data ?? []) as {
        submitted_at: string
        stock_audit: Json | null
        pharmacy_customer_id: string
        customers: { name: string } | null
      }[]
    },
  })

  const rows = useMemo((): { submitted_at: string; pharmacy_name: string; in_stock: boolean | null }[] => {
    if (!visitsQ.data) return []
    return extractSeededProductMovement({
      visits: visitsQ.data,
      productId: agreement.product_id,
    })
  }, [visitsQ.data, agreement.product_id])

  const fac = agreement.crm_health_facilities?.name ?? 'Facility'
  const prod =
    agreement.products?.generic_name
      ? `${agreement.products.brand_name} (${agreement.products.generic_name})`
      : agreement.products?.brand_name ?? 'Product'

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black/35 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-white">{prod}</p>
          <p className="text-xs text-zinc-400 mt-0.5">{fac}</p>
          <p className="text-[10px] uppercase tracking-wide text-zinc-500 mt-1">Status · {agreement.status}</p>
        </div>
        <Button type="button" size="sm" variant="ghost" className="text-rose-300" disabled={removing} onClick={onRemove}>
          <Trash2 className="w-4 h-4" aria-hidden />
        </Button>
      </div>
      <div className="mt-3 border-t border-white/[0.06] pt-3">
        <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
          Stock signal trail (seeded SKU · last 120d)
        </p>
        {visitsQ.isLoading ? (
          <Spinner size="sm" />
        ) : rows.length === 0 ? (
          <p className="text-xs text-zinc-500">No pharmacy audits containing this product line yet.</p>
        ) : (
          <ul className="text-xs space-y-1 max-h-40 overflow-auto">
            {rows.map((r, i) => (
              <li key={`${r.submitted_at}-${i}`} className="flex justify-between gap-2 text-zinc-300">
                <span className="truncate">{r.pharmacy_name}</span>
                <span className="tabular-nums text-zinc-500 shrink-0">
                  {new Date(r.submitted_at).toLocaleDateString()}
                </span>
                <span
                  className={
                    r.in_stock === true ? 'text-emerald-400 shrink-0' : r.in_stock === false ? 'text-rose-400 shrink-0' : 'text-zinc-500'
                  }
                >
                  {r.in_stock === true ? 'In stock' : r.in_stock === false ? 'OOS' : '—'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
