import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import Badge from '@/components/ui/Badge'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import { useHifeCustomers } from '../../modules/hife/useHifeCustomers'
import { useLtrProducts } from '../../modules/hife/useLtrProducts'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import { cn, getErrorMessage } from '@/lib/utils'
import {
  channelSummary,
  PARTNER_TYPE_LABELS,
  PARTNER_TYPE_SHORT,
  PARTNER_TYPES_ORDER,
  SEEDING_CATEGORY_LABELS,
  UGC_STATUS_LABELS,
  isValidSeedingCategory,
  type SeedingPartnerType,
  type SeedingProductCategory,
  type UgcStatus,
} from '../../modules/hife/seedingTypes'
import Spinner from '@/components/ui/Spinner'

type PartnerRow = {
  id: string
  display_name: string
  partner_type: SeedingPartnerType
  handle: string | null
  platform: string | null
  specialty: string | null
  clinic_name: string | null
  organization_name: string | null
  contact_notes: string | null
}

type TrackingRow = {
  id: string
  partner_id: string
  pharmacy_customer_id: string
  product_id: string | null
  product_category: SeedingProductCategory
  campaign_label: string | null
  product_notes: string | null
  status: UgcStatus
  expected_margin_pct: number | null
  expected_margin_notes: string | null
  launch_support_notes: string | null
  scheduled_post_date: string | null
  post_url: string | null
  ugc_asset_url: string | null
  notes: string | null
  products: { brand_name: string; generic_name: string | null } | null
}

function partnerTypeBadgeVariant(
  t: SeedingPartnerType,
): 'purple' | 'blue' | 'green' | 'amber' | 'gray' {
  switch (t) {
    case 'influencer_social':
      return 'purple'
    case 'medical_professional':
      return 'blue'
    case 'pharmacy_partner':
      return 'green'
    case 'community_leader':
      return 'amber'
    default:
      return 'gray'
  }
}

function seedingCategoryFromRegistry(cat: string | null | undefined): SeedingProductCategory {
  return cat && isValidSeedingCategory(cat) ? cat : 'cosmetics_skincare'
}

function seedingProductCell(r: TrackingRow) {
  if (r.products?.brand_name) {
    return (
      <div className="text-xs">
        <div className="font-semibold">{r.products.brand_name}</div>
        {r.products.generic_name ? (
          <div className="text-muted-foreground mt-0.5">{r.products.generic_name}</div>
        ) : null}
        <div className="text-[10px] text-muted-foreground mt-1">{SEEDING_CATEGORY_LABELS[r.product_category]}</div>
      </div>
    )
  }
  return (
    <div className="text-xs">
      <span className="text-muted-foreground italic">Legacy agreement</span>
      <div className="mt-0.5">{SEEDING_CATEGORY_LABELS[r.product_category]}</div>
    </div>
  )
}

function partnerSubtitle(p: PartnerRow): string | null {
  switch (p.partner_type) {
    case 'influencer_social':
      return [p.handle ? `@${p.handle}` : null, p.platform].filter(Boolean).join(' · ') || null
    case 'medical_professional':
      return [p.specialty, p.clinic_name].filter(Boolean).join(' · ') || null
    case 'pharmacy_partner':
      return p.clinic_name || null
    case 'community_leader':
      return p.organization_name || null
    default:
      return null
  }
}

const selectCls =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

export default function UgcTrackerPage() {
  const qc = useQueryClient()
  const { data: pharmacies = [] } = useHifeCustomers('pharmacy')
  const { data: ltrProducts = [], isLoading: loadLtrProducts } = useLtrProducts()
  const productById = useMemo(() => new Map(ltrProducts.map((p) => [p.id, p])), [ltrProducts])

  const { data: partners = [], isLoading: loadPartners } = useQuery({
    queryKey: queryKeys.hife.seedingPartners(),
    queryFn: async (): Promise<PartnerRow[]> => {
      const { data, error } = await supabase
        .from('crm_seeding_partners')
        .select(
          'id, display_name, partner_type, handle, platform, specialty, clinic_name, organization_name, contact_notes',
        )
        .order('display_name')
      if (error) throw error
      return (data ?? []).map((r) => ({
        ...r,
        partner_type: r.partner_type as SeedingPartnerType,
      }))
    },
  })

  const { data: tracking = [], isLoading: loadTrack } = useQuery({
    queryKey: queryKeys.hife.ugcTracking(),
    queryFn: async (): Promise<TrackingRow[]> => {
      const { data, error } = await supabase
        .from('crm_pharmacy_ugc_tracking')
        .select(
          'id, partner_id, pharmacy_customer_id, product_id, product_category, campaign_label, product_notes, status, expected_margin_pct, expected_margin_notes, launch_support_notes, scheduled_post_date, post_url, ugc_asset_url, notes, products ( brand_name, generic_name )',
        )
        .order('updated_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map((r) => {
        const row = r as unknown as TrackingRow & {
          products?: { brand_name: string; generic_name: string | null } | { brand_name: string; generic_name: string | null }[] | null
        }
        const emb = row.products
        const prodEmb = Array.isArray(emb) ? emb[0] ?? null : emb ?? null
        return {
          ...row,
          product_category: row.product_category as SeedingProductCategory,
          status: row.status as UgcStatus,
          products: prodEmb,
        }
      })
    },
  })

  const pharmName = useMemo(() => new Map(pharmacies.map((p) => [p.id, p.name])), [pharmacies])
  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners])

  const [partnerType, setPartnerType] = useState<SeedingPartnerType>('influencer_social')
  const [displayName, setDisplayName] = useState('')
  const [handle, setHandle] = useState('')
  const [platform, setPlatform] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [clinicName, setClinicName] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [contactNotes, setContactNotes] = useState('')

  const addPartner = useMutation({
    mutationFn: async () => {
      const n = displayName.trim()
      if (!n) throw new Error('Partner name is required.')
      const { error } = await supabase.from('crm_seeding_partners').insert({
        display_name: n,
        partner_type: partnerType,
        handle: partnerType === 'influencer_social' ? handle.trim() || null : null,
        platform: partnerType === 'influencer_social' ? platform.trim() || null : null,
        specialty: partnerType === 'medical_professional' ? specialty.trim() || null : null,
        clinic_name:
          partnerType === 'medical_professional' || partnerType === 'pharmacy_partner'
            ? clinicName.trim() || null
            : null,
        organization_name: partnerType === 'community_leader' ? organizationName.trim() || null : null,
        contact_notes: contactNotes.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setDisplayName('')
      setHandle('')
      setPlatform('')
      setSpecialty('')
      setClinicName('')
      setOrganizationName('')
      setContactNotes('')
      await qc.invalidateQueries({ queryKey: queryKeys.hife.seedingPartners() })
      toast.success('Seeding partner added.')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const [trackPartner, setTrackPartner] = useState('')
  const [trackPharm, setTrackPharm] = useState('')
  const [trackProductId, setTrackProductId] = useState('')
  const [trackCampaign, setTrackCampaign] = useState('')
  const [trackMarginPct, setTrackMarginPct] = useState('')
  const [trackMarginNotes, setTrackMarginNotes] = useState('')
  const [trackLaunchSupport, setTrackLaunchSupport] = useState('')
  const [trackProductNotes, setTrackProductNotes] = useState('')

  const addTracking = useMutation({
    mutationFn: async () => {
      if (!trackPartner || !trackPharm) throw new Error('Choose a seeding partner and pharmacy.')
      if (!trackProductId) throw new Error('Choose an exclusive LTR product from the registry.')
      const prod = productById.get(trackProductId)
      if (!prod) throw new Error('Selected product is no longer available.')
      const marginPct = trackMarginPct.trim()
      const { error } = await supabase.from('crm_pharmacy_ugc_tracking').insert({
        partner_id: trackPartner,
        pharmacy_customer_id: trackPharm,
        product_id: trackProductId,
        product_category: seedingCategoryFromRegistry(prod.seeding_category),
        campaign_label: trackCampaign.trim() || null,
        product_notes: trackProductNotes.trim() || null,
        expected_margin_pct: marginPct ? Number(marginPct) : null,
        expected_margin_notes: trackMarginNotes.trim() || null,
        launch_support_notes: trackLaunchSupport.trim() || null,
        status: 'sample_delivered',
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setTrackProductId('')
      setTrackCampaign('')
      setTrackMarginPct('')
      setTrackMarginNotes('')
      setTrackLaunchSupport('')
      setTrackProductNotes('')
      await qc.invalidateQueries({ queryKey: queryKeys.hife.ugcTracking() })
      toast.success('Seeding agreement logged.')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: UgcStatus }) => {
      const { error } = await supabase.from('crm_pharmacy_ugc_tracking').update({ status }).eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.hife.ugcTracking() })
      toast.success('Status updated.')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const loading = loadPartners || loadTrack || loadLtrProducts

  const selectedTrackProduct = trackProductId ? productById.get(trackProductId) : undefined

  return (
    <HifeCrmGate>
      <div className="space-y-8 max-w-5xl">
        <Link to="/crm" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-4 h-4" />
          HIFE CRM
        </Link>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Product seeding tracker</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Multi-channel seeding — social influencers, clinical partners, retailers, and community leaders.
            Agreements use exclusive LTR registry SKUs (brand-forward); category drives channel summaries from the registry.
          </p>
        </div>

        {loading && (
          <div className="flex justify-center py-8">
            <Spinner size="md" />
          </div>
        )}

        <section className="rounded-xl border border-border bg-card p-4 space-y-4">
          <h2 className="text-sm font-semibold">Seeding partners</h2>
          <p className="text-xs text-muted-foreground">
            Formerly &quot;influencers only&quot; — register any promotion agent for your seeding network.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="partner-type">Partner type</Label>
              <select
                id="partner-type"
                className={selectCls}
                value={partnerType}
                onChange={(e) => setPartnerType(e.target.value as SeedingPartnerType)}
              >
                {PARTNER_TYPES_ORDER.map((t) => (
                  <option key={t} value={t}>
                    {PARTNER_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="partner-name">Display name</Label>
              <Input
                id="partner-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Person or organization name"
              />
            </div>
          </div>

          {partnerType === 'influencer_social' && (
            <div className="grid gap-3 sm:grid-cols-2 rounded-lg border border-purple-500/20 bg-purple-500/5 p-3">
              <div className="space-y-1.5">
                <Label htmlFor="partner-handle">Handle</Label>
                <Input id="partner-handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@username" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="partner-platform">Platform</Label>
                <Input id="partner-platform" value={platform} onChange={(e) => setPlatform(e.target.value)} placeholder="Instagram, TikTok…" />
              </div>
            </div>
          )}

          {partnerType === 'medical_professional' && (
            <div className="grid gap-3 sm:grid-cols-2 rounded-lg border border-sky-500/20 bg-sky-500/5 p-3">
              <div className="space-y-1.5">
                <Label htmlFor="partner-specialty">Specialty</Label>
                <Input id="partner-specialty" value={specialty} onChange={(e) => setSpecialty(e.target.value)} placeholder="Dermatology, GP…" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="partner-clinic">Clinic name</Label>
                <Input id="partner-clinic" value={clinicName} onChange={(e) => setClinicName(e.target.value)} />
              </div>
            </div>
          )}

          {partnerType === 'pharmacy_partner' && (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 space-y-1.5">
              <Label htmlFor="partner-pharm-site">Pharmacy / site name</Label>
              <Input id="partner-pharm-site" value={clinicName} onChange={(e) => setClinicName(e.target.value)} />
            </div>
          )}

          {partnerType === 'community_leader' && (
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 space-y-1.5">
              <Label htmlFor="partner-org">Organization / community</Label>
              <Input id="partner-org" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} placeholder="NGO, church, local group…" />
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="partner-notes">Contact notes (optional)</Label>
            <Input id="partner-notes" value={contactNotes} onChange={(e) => setContactNotes(e.target.value)} />
          </div>

          <Button type="button" onClick={() => addPartner.mutate()} disabled={addPartner.isPending}>
            {addPartner.isPending ? 'Adding…' : 'Add seeding partner'}
          </Button>

          {partners.length > 0 && (
            <ul className="text-sm divide-y divide-border border border-border rounded-lg overflow-hidden">
              {partners.map((p) => (
                <li key={p.id} className="px-3 py-2.5 flex flex-wrap items-start gap-2">
                  <Badge label={PARTNER_TYPE_SHORT[p.partner_type]} variant={partnerTypeBadgeVariant(p.partner_type)} />
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{p.display_name}</span>
                    {partnerSubtitle(p) && (
                      <p className="text-xs text-muted-foreground mt-0.5">{partnerSubtitle(p)}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-4 space-y-4">
          <h2 className="text-sm font-semibold">New seeding agreement</h2>
          <p className="text-xs text-muted-foreground">
            Link partner → pharmacy to a promoted brand SKU from the LTR registry. Margin and launch support follow your retailer
            guide.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Seeding partner</Label>
              <select className={selectCls} value={trackPartner} onChange={(e) => setTrackPartner(e.target.value)}>
                <option value="">Select…</option>
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {PARTNER_TYPE_SHORT[p.partner_type]} — {p.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label>Pharmacy</Label>
              <select className={selectCls} value={trackPharm} onChange={(e) => setTrackPharm(e.target.value)}>
                <option value="">Select…</option>
                {pharmacies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Exclusive LTR product</Label>
              <select
                className={selectCls}
                value={trackProductId}
                onChange={(e) => setTrackProductId(e.target.value)}
                disabled={loadLtrProducts}
              >
                <option value="">{loadLtrProducts ? 'Loading…' : 'Select registry SKU…'}</option>
                {ltrProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand_name}
                    {p.generic_name ? ` — ${p.generic_name}` : ''}
                  </option>
                ))}
              </select>
              {ltrProducts.length === 0 && !loadLtrProducts ? (
                <p className="text-xs text-amber-600 dark:text-amber-500">
                  No active exclusive LTR products in the registry. Add rows under the product registry (admin) or sync the
                  database.
                </p>
              ) : null}
              {selectedTrackProduct ? (
                <p className="text-xs text-muted-foreground">
                  Registry channel category:{' '}
                  <span className="font-medium text-foreground">
                    {SEEDING_CATEGORY_LABELS[seedingCategoryFromRegistry(selectedTrackProduct.seeding_category)]}
                  </span>
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="track-campaign">Campaign label (optional)</Label>
              <Input id="track-campaign" value={trackCampaign} onChange={(e) => setTrackCampaign(e.target.value)} />
            </div>
          </div>

          <div className="rounded-lg border border-primary/25 bg-primary/5 p-4 space-y-3">
            <p className="text-xs font-medium text-primary">Commercial terms (retailer / distributor guide)</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="margin-pct">Expected margin (%)</Label>
                <Input
                  id="margin-pct"
                  type="number"
                  step="0.1"
                  min={0}
                  max={100}
                  value={trackMarginPct}
                  onChange={(e) => setTrackMarginPct(e.target.value)}
                  placeholder="Shelf-space margin"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="margin-notes">Margin expectations (detail)</Label>
                <Textarea
                  id="margin-notes"
                  rows={2}
                  value={trackMarginNotes}
                  onChange={(e) => setTrackMarginNotes(e.target.value)}
                  placeholder="What margin makes this SKU worth listing?"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="launch-support">Launch support agreed</Label>
              <Textarea
                id="launch-support"
                rows={2}
                value={trackLaunchSupport}
                onChange={(e) => setTrackLaunchSupport(e.target.value)}
                placeholder="Samples, POS, promos, training, reorder criteria…"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="product-notes">Product / SKU notes (optional)</Label>
            <Input id="product-notes" value={trackProductNotes} onChange={(e) => setTrackProductNotes(e.target.value)} />
          </div>

          <Button
            type="button"
            onClick={() => addTracking.mutate()}
            disabled={addTracking.isPending || !trackProductId || ltrProducts.length === 0}
          >
            {addTracking.isPending ? 'Saving…' : 'Log seeding agreement'}
          </Button>
        </section>

        <section className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/30">
            <h2 className="text-sm font-semibold">Active seeding</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Channel = partner type + registry category; brand name is primary for LTR-linked rows.
            </p>
          </div>
          {tracking.length === 0 ? (
            <p className="text-sm text-muted-foreground p-4">No seeding rows yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[720px]">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase">
                    <th className="px-3 py-2 font-medium">Channel</th>
                    <th className="px-3 py-2 font-medium">Partner</th>
                    <th className="px-3 py-2 font-medium">Pharmacy</th>
                    <th className="px-3 py-2 font-medium">Product</th>
                    <th className="px-3 py-2 font-medium">Margin</th>
                    <th className="px-3 py-2 font-medium">Launch support</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tracking.map((r) => {
                    const p = partnerById.get(r.partner_id)
                    const pType = p?.partner_type ?? 'influencer_social'
                    return (
                      <tr key={r.id} className="border-b border-border/70 last:border-0 align-top">
                        <td className="px-3 py-2">
                          <div className="flex flex-col gap-1">
                            <Badge label={PARTNER_TYPE_SHORT[pType]} variant={partnerTypeBadgeVariant(pType)} />
                            <span className="text-[10px] text-muted-foreground leading-tight">
                              {channelSummary(pType, r.product_category)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <span className="font-medium">{p?.display_name ?? '—'}</span>
                          {p && partnerSubtitle(p) && (
                            <p className="text-xs text-muted-foreground mt-0.5">{partnerSubtitle(p)}</p>
                          )}
                        </td>
                        <td className="px-3 py-2">{pharmName.get(r.pharmacy_customer_id) ?? '—'}</td>
                        <td className="px-3 py-2">{seedingProductCell(r)}</td>
                        <td className="px-3 py-2 text-xs">
                          {r.expected_margin_pct != null ? (
                            <span className="font-medium">{r.expected_margin_pct}%</span>
                          ) : (
                            '—'
                          )}
                          {r.expected_margin_notes && (
                            <p className="text-muted-foreground mt-0.5 line-clamp-2">{r.expected_margin_notes}</p>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-muted-foreground max-w-[140px]">
                          <p className="line-clamp-3">{r.launch_support_notes ?? '—'}</p>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            className={cn('rounded-md border border-border bg-background px-2 py-1 text-xs w-full min-w-[7rem]')}
                            value={r.status}
                            onChange={(e) =>
                              updateStatus.mutate({ id: r.id, status: e.target.value as UgcStatus })
                            }
                          >
                            {(Object.keys(UGC_STATUS_LABELS) as UgcStatus[]).map((k) => (
                              <option key={k} value={k}>
                                {UGC_STATUS_LABELS[k]}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </HifeCrmGate>
  )
}
