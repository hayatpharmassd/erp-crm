import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, Check, ChevronRight, ClipboardList, MapPin } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../../lib/supabase'
import { cn, getErrorMessage } from '../../../lib/utils'
import { useAuth } from '../../../hooks/useAuth'
import { captureSubmitCoordinates } from '@/modules/hife/field/captureSubmitCoordinates'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import Spinner from '@/components/ui/Spinner'
import type { Json } from '../../../types/database'
import type { CollectionPaymentStatus } from '@/modules/hife/manager/followUpQueue'
import {
  COMPETITOR_PRODUCT_PRESETS,
  EXPIRY_RISK_OPTIONS,
  type ExpiryRiskOption,
  TERRITORY_LABEL,
} from './commercialVisitConstants'

type Facility = {
  id: string
  name: string
  territory_zone: string | null
  territory_segment: 'A' | 'B' | 'C'
}

type PharmRow = {
  pharmacy_customer_id: string
  sort_order: number
  customers: { id: string; name: string; crm_status: string; territory_segment: string | null } | null
}

type ProductRow = {
  id: string
  brand_name: string
  generic_name: string | null
  seeding_category: string | null
}

export type StockLine = {
  product_id: string
  brand_name: string
  in_stock: boolean
  quantity: string
  expiry_risk: ExpiryRiskOption
}

const STEPS = [
  'Facility',
  'Pharmacy',
  'Stock audit',
  'Competitor',
  'Order & activation',
  'Summary',
] as const

function isPriorityProduct(p: ProductRow, idx: number): boolean {
  if (p.seeding_category === 'pharmaceuticals') return true
  return idx < 3
}

export default function PharmacyVisitWizard() {
  const qc = useQueryClient()
  const { user } = useAuth()
  const [step, setStep] = useState(0)
  const [facilityId, setFacilityId] = useState<string>('')
  const [pharmacyId, setPharmacyId] = useState<string>('')
  const [search, setSearch] = useState('')
  const [stockLines, setStockLines] = useState<StockLine[]>([])
  const [competitorAvailable, setCompetitorAvailable] = useState<boolean | null>(null)
  const [competitorPicks, setCompetitorPicks] = useState<string[]>([])
  const [competitorPromo, setCompetitorPromo] = useState<boolean | null>(null)
  const [competitorNotes, setCompetitorNotes] = useState('')
  const [orderTaken, setOrderTaken] = useState<boolean | null>(null)
  const [orderValue, setOrderValue] = useState('')
  const [staffTrained, setStaffTrained] = useState<boolean | null>(null)
  const [miniActivation, setMiniActivation] = useState<boolean | null>(null)
  const [collectionPaymentStatus, setCollectionPaymentStatus] = useState<CollectionPaymentStatus>('na')
  const [promisedFulfillmentDate, setPromisedFulfillmentDate] = useState('')
  const [orderDelayed, setOrderDelayed] = useState(false)
  const [delayNotes, setDelayNotes] = useState('')
  const visitAnchorIsoRef = useRef<string | null>(null)

  const facilitiesQ = useQuery({
    queryKey: ['crm', 'health_facilities'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_health_facilities')
        .select('id,name,territory_zone,territory_segment')
        .order('name')
      if (error) throw error
      return (data ?? []) as Facility[]
    },
  })

  const filteredFacilities = useMemo(() => {
    const q = search.trim().toLowerCase()
    const rows = facilitiesQ.data ?? []
    if (!q) return rows
    return rows.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        (f.territory_zone ?? '').toLowerCase().includes(q),
    )
  }, [facilitiesQ.data, search])

  const pharmQ = useQuery({
    queryKey: ['crm', 'facility_pharmacies', facilityId],
    enabled: !!facilityId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_facility_pharmacies')
        .select(
          'pharmacy_customer_id, sort_order, customers(id,name,crm_status,territory_segment)',
        )
        .eq('facility_id', facilityId)
        .order('sort_order', { ascending: true })
      if (error) throw error
      return (data ?? []) as PharmRow[]
    },
  })

  const lastVisitQ = useQuery({
    queryKey: ['crm', 'last_pharmacy_visit', facilityId, pharmacyId],
    enabled: !!facilityId && !!pharmacyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_pharmacy_smart_visits')
        .select('submitted_at')
        .eq('facility_id', facilityId)
        .eq('pharmacy_customer_id', pharmacyId)
        .order('submitted_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return data?.submitted_at ?? null
    },
  })

  const productsQ = useQuery({
    queryKey: ['crm', 'ltr_products_pharmacy_wizard'],
    enabled: step === 2,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('products')
        .select('id,brand_name,generic_name,seeding_category')
        .eq('is_active', true)
        .is('deleted_at', null)
        .eq('is_ltr_exclusive', true)
        .order('brand_name')
      if (error) throw error
      return (data ?? []) as ProductRow[]
    },
  })

  // Hydrate stock lines when entering step 2 (stock audit screen index 2)
  const products = useMemo(() => productsQ.data ?? [], [productsQ.data])

  useEffect(() => {
    setStockLines([])
  }, [pharmacyId])

  useEffect(() => {
    if (step !== 2 || products.length === 0 || stockLines.length > 0) return
    setStockLines(
      products.map((p) => ({
        product_id: p.id,
        brand_name: p.generic_name ? `${p.brand_name} (${p.generic_name})` : p.brand_name,
        in_stock: true,
        quantity: '',
        expiry_risk: 'none',
      })),
    )
  }, [step, products, stockLines.length])

  useEffect(() => {
    const rows = pharmQ.data
    if (step !== 1 || !rows || rows.length !== 1) return
    const onlyId = rows[0].pharmacy_customer_id
    setPharmacyId((prev) => (prev === onlyId ? prev : onlyId))
  }, [step, pharmQ.data])

  const selectedFacility = facilitiesQ.data?.find((f) => f.id === facilityId)
  const selectedPharmacy = pharmQ.data?.find((r) => r.pharmacy_customer_id === pharmacyId)

  const submit = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error('Sign in required.')
      if (!facilityId || !pharmacyId) throw new Error('Pick facility and pharmacy.')

      const stock_issues = stockLines.filter((l) => !l.in_stock).map((l) => l.brand_name)
      const expiry_risks = stockLines.filter((l) => l.expiry_risk !== 'none')

      const summary_snapshot = {
        stock_issues,
        expiry_risks: expiry_risks.map((l) => ({
          product: l.brand_name,
          risk: l.expiry_risk,
        })),
        competitor_activity: {
          competitor_products_available: competitorAvailable,
          competitor_products: competitorPicks,
          promotions: competitorPromo,
          notes: competitorNotes.trim() || null,
        },
        order_taken: orderTaken,
        staff_trained: staffTrained,
        mini_activation: miniActivation,
        collection_payment_status: collectionPaymentStatus,
      }

      const geo = await captureSubmitCoordinates()

      const payload = {
        facility_id: facilityId,
        pharmacy_customer_id: pharmacyId,
        profile_id: user.id,
        visit_started_at: visitAnchorIsoRef.current,
        submit_latitude: geo?.lat ?? null,
        submit_longitude: geo?.lng ?? null,
        stock_audit: stockLines as unknown as Json,
        competitor_check: {
          competitor_products_available: competitorAvailable,
          competitor_products: competitorPicks,
          promotions: competitorPromo,
          notes: competitorNotes.trim() || null,
        } as unknown as Json,
        order_activation: {
          order_taken: orderTaken,
          order_value: orderValue.trim() || null,
          staff_trained: staffTrained,
          mini_activation: miniActivation,
          promised_fulfillment_date: promisedFulfillmentDate.trim() || null,
          order_delayed: orderTaken ? orderDelayed : false,
          delay_notes: orderDelayed ? delayNotes.trim() || null : null,
        } as unknown as Json,
        summary_snapshot: summary_snapshot as unknown as Json,
      }

      const { error } = await supabase.from('crm_pharmacy_smart_visits').insert(payload)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Pharmacy visit submitted. Doctor flow is unlocked for 8 hours at this facility.')
      void qc.invalidateQueries({ queryKey: ['crm'] })
      setStep(0)
      setFacilityId('')
      setPharmacyId('')
      setStockLines([])
      setCompetitorAvailable(null)
      setCompetitorPicks([])
      setCompetitorPromo(null)
      setCompetitorNotes('')
      setOrderTaken(null)
      setOrderValue('')
      setStaffTrained(null)
      setMiniActivation(null)
      setCollectionPaymentStatus('na')
      setPromisedFulfillmentDate('')
      setOrderDelayed(false)
      setDelayNotes('')
      visitAnchorIsoRef.current = null
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const canNextFromCompetitor = competitorAvailable !== null && competitorPromo !== null
  const canNextFromOrder =
    orderTaken !== null && staffTrained !== null && miniActivation !== null

  function toggleCompetitor(name: string) {
    setCompetitorPicks((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name],
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div
        className={cn(
          'relative overflow-hidden rounded-3xl border border-white/10',
          'bg-gradient-to-br from-slate-950 via-zinc-900 to-indigo-950',
          'shadow-[0_0_80px_-20px_rgba(99,102,241,0.55)] text-white',
        )}
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(251,191,36,0.12),transparent_50%)] pointer-events-none" />
        <div className="relative p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <Link
                to="/crm"
                className="inline-flex items-center gap-1 text-xs font-medium text-white/65 hover:text-white mb-3"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
                CRM home
              </Link>
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-amber-400/90">
                Pharmacy-first intelligence
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight">
                Pharmacy smart visit
              </h1>
              <p className="mt-2 text-sm text-white/75 max-w-xl leading-relaxed">
                Six-screen flow per App Visit Specifications — unlocks doctor detailing for{' '}
                <strong className="text-white">8 hours</strong> at this compound after submit.
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-xs text-white/80 backdrop-blur-sm">
              <p className="font-semibold text-white mb-1 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-amber-400" aria-hidden />
                Step {step + 1} / {STEPS.length}
              </p>
              <p className="text-white/65">{STEPS[step]}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STEPS.map((label, i) => (
              <button
                key={label}
                type="button"
                onClick={() => i <= step && setStep(i)}
                disabled={i > step}
                className={cn(
                  'rounded-full px-3 py-1 text-[11px] font-medium transition-colors border',
                  i === step
                    ? 'bg-amber-500/25 border-amber-400/60 text-amber-100'
                    : i < step
                      ? 'border-white/20 text-white/70 hover:bg-white/10'
                      : 'border-white/10 text-white/35 cursor-not-allowed',
                )}
              >
                {i + 1}. {label}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/25 p-5 sm:p-6 backdrop-blur-md min-h-[280px]">
            {facilitiesQ.isLoading ? (
              <div className="flex justify-center py-16">
                <Spinner size="md" />
              </div>
            ) : facilitiesQ.error ? (
              <p className="text-sm text-rose-300">{getErrorMessage(facilitiesQ.error)}</p>
            ) : step === 0 ? (
              <div className="space-y-4">
                <Label className="text-white/85">Select health facility</Label>
                <Input
                  placeholder="Search facility or territory zone…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="bg-white/10 border-white/20 text-white placeholder:text-white/40"
                />
                <ul className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {filteredFacilities.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setFacilityId(f.id)
                          visitAnchorIsoRef.current = null
                          setPharmacyId('')
                          setStep(1)
                        }}
                        className={cn(
                          'w-full rounded-xl border px-4 py-3 text-left transition-colors flex items-start gap-3',
                          facilityId === f.id
                            ? 'border-amber-400/70 bg-amber-500/15'
                            : 'border-white/15 bg-white/[0.04] hover:bg-white/[0.08]',
                        )}
                      >
                        <MapPin className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden />
                        <div className="min-w-0">
                          <p className="font-medium truncate">{f.name}</p>
                          <p className="text-xs text-white/55 mt-0.5">
                            {[f.territory_zone, TERRITORY_LABEL[f.territory_segment]]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-white/35 shrink-0 ml-auto mt-1" />
                      </button>
                    </li>
                  ))}
                </ul>
                {filteredFacilities.length === 0 ? (
                  <p className="text-sm text-white/55">
                    No facilities assigned to your login yet. Ask an administrator to create{' '}
                    <code className="text-xs bg-black/30 px-1 rounded">crm_health_facilities</code> rows and grant{' '}
                    <code className="text-xs bg-black/30 px-1 rounded">crm_rep_facility_access</code>.
                  </p>
                ) : null}
              </div>
            ) : step === 1 ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-white/55 uppercase tracking-wide">Facility</p>
                    <p className="font-semibold">{selectedFacility?.name}</p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(0)}>
                    Change
                  </Button>
                </div>
                {pharmQ.isLoading ? (
                  <Spinner size="md" />
                ) : pharmQ.data?.length === 1 ? (
                  <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-4">
                    <p className="text-sm font-medium text-emerald-100">Single pharmacy — auto-selected</p>
                    <p className="text-lg font-semibold mt-1">
                      {pharmQ.data[0].customers?.name ?? 'Pharmacy'}
                    </p>
                    <Button type="button" className="mt-4" onClick={() => {
                      visitAnchorIsoRef.current = new Date().toISOString()
                      setStep(2)
                    }}>
                      Start visit
                    </Button>
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {(pharmQ.data ?? []).map((row) => (
                      <li key={row.pharmacy_customer_id}>
                        <button
                          type="button"
                          onClick={() => {
                            visitAnchorIsoRef.current = new Date().toISOString()
                            setPharmacyId(row.pharmacy_customer_id)
                            setStep(2)
                          }}
                          className="w-full rounded-xl border border-white/15 bg-white/[0.05] px-4 py-3 text-left hover:bg-white/[0.09]"
                        >
                          <p className="font-medium">{row.customers?.name ?? 'Pharmacy'}</p>
                          <p className="text-xs text-white/55 mt-1">
                            Segment{' '}
                            {row.customers?.territory_segment
                              ? TERRITORY_LABEL[row.customers.territory_segment as 'A' | 'B' | 'C']
                              : '—'}{' '}
                            · Last visit{' '}
                            {row.pharmacy_customer_id === pharmacyId && lastVisitQ.data
                              ? new Date(lastVisitQ.data).toLocaleDateString()
                              : '—'}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : step === 2 ? (
              <div className="space-y-4">
                <div className="flex justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs text-white/55">Stock audit</p>
                    <p className="font-semibold">{selectedPharmacy?.customers?.name}</p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
                    Back
                  </Button>
                </div>
                {productsQ.isLoading ? (
                  <Spinner size="md" />
                ) : (
                  <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
                    {products.map((p, idx) => {
                      const line = stockLines.find((l) => l.product_id === p.id)
                      if (!line) return null
                      const priority = isPriorityProduct(p, idx)
                      return (
                        <div
                          key={p.id}
                          className="rounded-xl border border-white/12 bg-white/[0.04] p-4 space-y-3"
                        >
                          <div className="flex flex-wrap justify-between gap-2">
                            <p className="font-medium">
                              {line.brand_name}
                              {priority ? (
                                <span className="ml-2 text-amber-400" aria-hidden>
                                  ★
                                </span>
                              ) : null}
                            </p>
                            <div className="flex gap-3 text-xs">
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="radio"
                                  checked={line.in_stock}
                                  onChange={() =>
                                    setStockLines((rows) =>
                                      rows.map((r) =>
                                        r.product_id === p.id ? { ...r, in_stock: true } : r,
                                      ),
                                    )
                                  }
                                />
                                In stock
                              </label>
                              <label className="flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="radio"
                                  checked={!line.in_stock}
                                  onChange={() =>
                                    setStockLines((rows) =>
                                      rows.map((r) =>
                                        r.product_id === p.id ? { ...r, in_stock: false } : r,
                                      ),
                                    )
                                  }
                                />
                                No stock
                              </label>
                            </div>
                          </div>
                          <div className="grid sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <Label className="text-xs text-white/65">Quantity (optional)</Label>
                              <Input
                                value={line.quantity}
                                onChange={(e) =>
                                  setStockLines((rows) =>
                                    rows.map((r) =>
                                      r.product_id === p.id ? { ...r, quantity: e.target.value } : r,
                                    ),
                                  )
                                }
                                className="bg-white/10 border-white/20 text-white"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs text-white/65">Expiry risk</Label>
                              <select
                                value={line.expiry_risk}
                                onChange={(e) =>
                                  setStockLines((rows) =>
                                    rows.map((r) =>
                                      r.product_id === p.id
                                        ? {
                                            ...r,
                                            expiry_risk: e.target.value as ExpiryRiskOption,
                                          }
                                        : r,
                                    ),
                                  )
                                }
                                className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                              >
                                {EXPIRY_RISK_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value} className="text-black">
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          {!line.in_stock ? (
                            <p className="text-[11px] text-amber-300">
                              Flags doctor visit — investigate demand pull-through with linked prescribers.
                            </p>
                          ) : null}
                          {line.expiry_risk !== 'none' ? (
                            <p className="text-[11px] text-rose-300">
                              Expiry risk logged for weekly pharmacy expiry dashboard.
                            </p>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                )}
                <Button type="button" onClick={() => setStep(3)} disabled={stockLines.length === 0}>
                  Next
                </Button>
              </div>
            ) : step === 3 ? (
              <div className="space-y-5">
                <p className="text-xs text-white/55 uppercase tracking-wide">Competitor check</p>
                <div className="flex gap-4 text-sm">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={competitorAvailable === true}
                      onChange={() => setCompetitorAvailable(true)}
                    />
                    Competitor products available — Yes
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={competitorAvailable === false}
                      onChange={() => setCompetitorAvailable(false)}
                    />
                    No
                  </label>
                </div>
                {competitorAvailable ? (
                  <div className="space-y-2">
                    <p className="text-xs text-white/65">Which ones? (multi-select)</p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {COMPETITOR_PRODUCT_PRESETS.map((name) => (
                        <label
                          key={name}
                          className="flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 cursor-pointer hover:bg-white/[0.06]"
                        >
                          <input
                            type="checkbox"
                            checked={competitorPicks.includes(name)}
                            onChange={() => toggleCompetitor(name)}
                          />
                          <span className="text-sm">{name}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="flex gap-4 text-sm">
                  <span className="text-white/65">Promotions?</span>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={competitorPromo === true}
                      onChange={() => setCompetitorPromo(true)}
                    />
                    Yes
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={competitorPromo === false}
                      onChange={() => setCompetitorPromo(false)}
                    />
                    No
                  </label>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-white/65">Notes (optional)</Label>
                  <Textarea
                    rows={3}
                    value={competitorNotes}
                    onChange={(e) => setCompetitorNotes(e.target.value)}
                    className="bg-white/10 border-white/20 text-white"
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setStep(2)}>
                    Back
                  </Button>
                  <Button type="button" disabled={!canNextFromCompetitor} onClick={() => setStep(4)}>
                    Next
                  </Button>
                </div>
              </div>
            ) : step === 4 ? (
              <div className="space-y-5">
                <p className="text-xs text-white/55 uppercase tracking-wide">Order & activation</p>
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-4 text-sm">
                    <span className="text-white/65">Order taken?</span>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={orderTaken === true}
                        onChange={() => setOrderTaken(true)}
                      />
                      Yes
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={orderTaken === false}
                        onChange={() => setOrderTaken(false)}
                      />
                      No
                    </label>
                  </div>
                  {orderTaken ? (
                    <div className="space-y-1 max-w-xs">
                      <Label className="text-xs text-white/65">Order value (optional)</Label>
                      <Input
                        type="number"
                        value={orderValue}
                        onChange={(e) => setOrderValue(e.target.value)}
                        className="bg-white/10 border-white/20 text-white"
                      />
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-4 text-sm">
                    <span className="text-white/65">Staff trained?</span>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={staffTrained === true}
                        onChange={() => setStaffTrained(true)}
                      />
                      Yes
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={staffTrained === false}
                        onChange={() => setStaffTrained(false)}
                      />
                      No
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <span className="text-white/65">Mini-activation?</span>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={miniActivation === true}
                        onChange={() => setMiniActivation(true)}
                      />
                      Yes
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        checked={miniActivation === false}
                        onChange={() => setMiniActivation(false)}
                      />
                      No
                    </label>
                  </div>
                  <div className="rounded-xl border border-cyan-500/25 bg-cyan-950/20 p-4 space-y-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-200/90">
                      Collections · payment posture
                    </p>
                    <Label className="text-xs text-white/70">Payment status vs this pharmacy</Label>
                    <select
                      value={collectionPaymentStatus}
                      onChange={(e) => setCollectionPaymentStatus(e.target.value as CollectionPaymentStatus)}
                      className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                    >
                      <option value="na" className="text-black">
                        Not assessed this visit
                      </option>
                      <option value="current" className="text-black">
                        Current / on terms
                      </option>
                      <option value="due_soon" className="text-black">
                        Due soon (watch)
                      </option>
                      <option value="overdue" className="text-black">
                        Overdue — escalate to manager
                      </option>
                    </select>
                    <p className="text-[11px] text-cyan-100/70">
                      Overdue selections surface automatically on the manager priority follow-up queue.
                    </p>
                  </div>
                  {orderTaken ? (
                    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4 space-y-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">
                        Fulfillment promise (optional)
                      </p>
                      <div className="space-y-1 max-w-xs">
                        <Label className="text-xs text-white/65">Promised fulfillment date</Label>
                        <Input
                          type="date"
                          value={promisedFulfillmentDate}
                          onChange={(e) => setPromisedFulfillmentDate(e.target.value)}
                          className="bg-white/10 border-white/20 text-white"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={orderDelayed}
                          onChange={(e) => setOrderDelayed(e.target.checked)}
                        />
                        Order delayed vs promise
                      </label>
                      {orderDelayed ? (
                        <div className="space-y-1">
                          <Label className="text-xs text-white/65">Delay context</Label>
                          <Textarea
                            rows={2}
                            value={delayNotes}
                            onChange={(e) => setDelayNotes(e.target.value)}
                            className="bg-white/10 border-white/20 text-white"
                            placeholder="SKU / batch / distributor hold-up…"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setStep(3)}>
                    Back
                  </Button>
                  <Button type="button" disabled={!canNextFromOrder} onClick={() => setStep(5)}>
                    Next
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-xs text-white/55 uppercase tracking-wide">Summary & submit</p>
                <ul className="space-y-3 text-sm text-white/85">
                  <li>
                    <strong className="text-white">Stock issues:</strong>{' '}
                    {stockLines.filter((l) => !l.in_stock).length
                      ? stockLines.filter((l) => !l.in_stock).map((l) => l.brand_name).join(', ')
                      : 'None flagged'}
                  </li>
                  <li>
                    <strong className="text-white">Expiry risks:</strong>{' '}
                    {stockLines.filter((l) => l.expiry_risk !== 'none').length || 'None'}
                  </li>
                  <li>
                    <strong className="text-white">Competitor:</strong>{' '}
                    {competitorAvailable ? competitorPicks.join(', ') || '—' : 'None noted'}
                  </li>
                  <li>
                    <strong className="text-white">Order:</strong>{' '}
                    {orderTaken ? `Yes${orderValue ? ` (${orderValue})` : ''}` : 'No'}
                  </li>
                </ul>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button type="button" variant="ghost" onClick={() => setStep(4)}>
                    Back
                  </Button>
                  <Button
                    type="button"
                    className="bg-gradient-to-r from-amber-500 to-orange-600 text-black font-semibold border-0 hover:opacity-95"
                    disabled={submit.isPending}
                    onClick={() => submit.mutate()}
                  >
                    {submit.isPending ? (
                      'Submitting…'
                    ) : (
                      <>
                        <Check className="w-4 h-4 mr-2 inline" aria-hidden />
                        Submit pharmacy visit
                      </>
                    )}
                  </Button>
                  <Link to="/crm/smart-visits/doctor">
                    <Button type="button" variant="secondary" size="sm">
                      Continue to doctor flow
                    </Button>
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
