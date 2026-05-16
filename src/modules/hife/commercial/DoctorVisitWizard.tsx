import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, ShieldAlert, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../../lib/supabase'
import { cn, getErrorMessage } from '../../../lib/utils'
import { useAuth } from '../../../hooks/useAuth'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { usePayrollEmployeeRow } from '@/modules/hr/leave/usePayrollEmployeeRow'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import Spinner from '@/components/ui/Spinner'
import type { Json } from '../../../types/database'
import type { StockLine } from './PharmacyVisitWizard'
import {
  COMMITMENT_TYPES,
  CONCERN_AXES,
  FEEDBACK_TYPES,
  KEY_MESSAGE_OPTIONS,
  OBJECTION_TYPES,
  TERRITORY_LABEL,
} from './commercialVisitConstants'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Tables } from '@/types/database'
import { BattlecardClinicalCard, BattlecardHookCard } from './BattlecardFieldCards'
import { BattlecardRefresherPiP } from './BattlecardRefresherPiP'
import { getObjectionRebuttal, parseClinicalProofLines } from './battlecardHelpers'
import { resolveTrainingVideoPlayUrl, youtubeIframeSrc } from './trainingVideoHelpers'
import { Switch } from '@/components/ui/switch'
import { captureSubmitCoordinates } from '@/modules/hife/field/captureSubmitCoordinates'
import { canUseDoctorCoachMode } from '@/modules/hife/field/salesManagerAccess'
import type { AppRole } from '@/types'

type BattlecardRow = Tables<'crm_product_battlecards'>

type Facility = {
  id: string
  name: string
  territory_zone: string | null
  territory_segment: 'A' | 'B' | 'C'
}

type DoctorRow = {
  id: string
  display_name: string
  specialty: string | null
  territory_segment: 'A' | 'B' | 'C'
}

type ProductRow = {
  id: string
  brand_name: string
  generic_name: string | null
  seeding_category: string | null
}

type GatePayload = {
  ok: boolean
  blocked_reason: string | null
  pharmacy_visit_id: string | null
  gate_expires_at: string | null
}

const STEPS = [
  'Facility',
  'Doctor',
  'Products',
  'Key message',
  'Objections',
  'Commitment',
  'Feedback',
  'Next steps',
] as const

function isPriorityProduct(p: ProductRow, idx: number): boolean {
  if (p.seeding_category === 'pharmaceuticals') return true
  return idx < 3
}

export default function DoctorVisitWizard() {
  const qc = useQueryClient()
  const { user, profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session) as AppRole | null
  const coachEligible = canUseDoctorCoachMode(effectiveRole)
  const { data: payrollEmp } = usePayrollEmployeeRow(profile?.id)
  const [step, setStep] = useState(0)
  const [facilityId, setFacilityId] = useState('')
  const [doctorId, setDoctorId] = useState('')
  const [selectedProducts, setSelectedProducts] = useState<Set<string>>(new Set())
  const [keyMessage, setKeyMessage] = useState<(typeof KEY_MESSAGE_OPTIONS)[number] | ''>('')
  const [keyNotes, setKeyNotes] = useState('')
  const [objectionRaised, setObjectionRaised] = useState<boolean | null>(null)
  const [objectionType, setObjectionType] = useState<(typeof OBJECTION_TYPES)[number] | ''>('')
  const [objectionNotes, setObjectionNotes] = useState('')
  const [battleFocusId, setBattleFocusId] = useState<string | null>(null)
  const [objectionDialogOpen, setObjectionDialogOpen] = useState(false)
  const [commitment, setCommitment] = useState<(typeof COMMITMENT_TYPES)[number] | ''>('')
  const [commitmentReason, setCommitmentReason] = useState('')
  const [feedbackType, setFeedbackType] = useState<(typeof FEEDBACK_TYPES)[number] | ''>('')
  const [feedbackConcernAxis, setFeedbackConcernAxis] =
    useState<(typeof CONCERN_AXES)[number] | ''>('')
  const [feedbackNotes, setFeedbackNotes] = useState('')
  const [coachMode, setCoachMode] = useState(false)
  const [coachedRepId, setCoachedRepId] = useState('')
  const [coachDetailing, setCoachDetailing] = useState(3)
  const [coachBattlecard, setCoachBattlecard] = useState(3)
  const [coachCommitment, setCoachCommitment] = useState(3)
  const [coachNotes, setCoachNotes] = useState('')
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

  const gateQ = useQuery({
    queryKey: ['crm', 'pharmacy_gate', facilityId],
    enabled: !!facilityId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('pharmacy_gate_status_for_facility', {
        p_facility_id: facilityId,
      })
      if (error) throw error
      return data as GatePayload
    },
    refetchInterval: 45_000,
  })

  const pharmacyVisitDetailQ = useQuery({
    queryKey: ['crm', 'pharmacy_visit_detail', gateQ.data?.pharmacy_visit_id],
    enabled: !!gateQ.data?.ok && !!gateQ.data?.pharmacy_visit_id,
    queryFn: async () => {
      const vid = gateQ.data!.pharmacy_visit_id!
      const { data, error } = await supabase
        .from('crm_pharmacy_smart_visits')
        .select('stock_audit, pharmacy_customer_id, customers(name)')
        .eq('id', vid)
        .single()
      if (error) throw error
      return data as {
        stock_audit: StockLine[] | null
        pharmacy_customer_id: string
        customers: { name: string } | null
      }
    },
  })

  const doctorsQ = useQuery({
    queryKey: ['crm', 'facility_doctors', facilityId],
    enabled: !!facilityId && gateQ.data?.ok === true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('crm_facility_doctors')
        .select('id,display_name,specialty,territory_segment')
        .eq('facility_id', facilityId)
        .order('display_name')
      if (error) throw error
      return (data ?? []) as DoctorRow[]
    },
  })

  const productsQ = useQuery({
    queryKey: ['crm', 'ltr_products_doctor_wizard'],
    enabled: step >= 2,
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

  useEffect(() => {
    const ids = [...selectedProducts]
    if (ids.length === 0) {
      setBattleFocusId(null)
      return
    }
    setBattleFocusId((prev) => (prev && ids.includes(prev) ? prev : ids[0]))
  }, [selectedProducts])

  const battlecardIdsKey = useMemo(() => [...selectedProducts].sort().join(','), [selectedProducts])

  const battlecardsQ = useQuery({
    queryKey: ['crm_product_battlecards_wizard', battlecardIdsKey],
    enabled: step >= 3 && selectedProducts.size > 0,
    queryFn: async (): Promise<BattlecardRow[]> => {
      const ids = [...selectedProducts]
      const { data, error } = await supabase.from('crm_product_battlecards').select('*').in('product_id', ids)
      if (error) throw error
      return (data ?? []) as BattlecardRow[]
    },
  })

  const battlecardMap = useMemo(() => {
    const m = new Map<string, BattlecardRow>()
    for (const row of battlecardsQ.data ?? []) {
      m.set(row.product_id, row)
    }
    return m
  }, [battlecardsQ.data])

  const battlecardFocus = battleFocusId ? battlecardMap.get(battleFocusId) ?? null : null

  const refresherPrefetchQ = useQuery({
    queryKey: [
      'battlecard_lobby_refresher_src',
      battleFocusId,
      battlecardFocus?.training_video_url ?? '',
    ],
    enabled:
      step >= 3 &&
      !!battlecardFocus?.training_video_url?.trim() &&
      !youtubeIframeSrc(battlecardFocus.training_video_url.trim()),
    queryFn: () => resolveTrainingVideoPlayUrl(battlecardFocus!.training_video_url!.trim()),
  })

  const scriptedRebuttal =
    objectionRaised && objectionType
      ? getObjectionRebuttal(battlecardFocus?.objection_responses ?? null, objectionType)
      : null

  const coachedTeamQ = useQuery({
    queryKey: ['profiles_coached_team', user?.id, effectiveRole],
    enabled: coachEligible && coachMode && !!user?.id,
    queryFn: async () => {
      let q = supabase
        .from('profiles')
        .select('id, full_name')
        .eq('status', 'active')
        .in('app_role', ['sales_representative', 'marketing_representative'])
        .order('full_name')
      if (effectiveRole === 'wholesale_manager' || effectiveRole === 'operations_manager') {
        q = q.eq('field_manager_profile_id', user!.id)
      }
      const { data, error } = await q
      if (error) throw error
      return data ?? []
    },
  })

  useEffect(() => {
    setDoctorId('')
    setSelectedProducts(new Set())
  }, [facilityId])

  useEffect(() => {
    if (!facilityId || step !== 1) return
    if (gateQ.data?.ok === false) setStep(0)
  }, [facilityId, step, gateQ.data?.ok])

  const oosIds = useMemo(() => {
    const audit = pharmacyVisitDetailQ.data?.stock_audit
    if (!Array.isArray(audit)) return new Set<string>()
    return new Set(
      audit.filter((row) => row && row.product_id && row.in_stock === false).map((row) => row.product_id),
    )
  }, [pharmacyVisitDetailQ.data?.stock_audit])

  const selectedFacility = facilitiesQ.data?.find((f) => f.id === facilityId)
  const selectedDoctor = doctorsQ.data?.find((d) => d.id === doctorId)
  const products = useMemo(() => productsQ.data ?? [], [productsQ.data])
  const battleFocusLabel = products.find((p) => p.id === battleFocusId)?.brand_name ?? 'SKU'

  const nextVisitPlan = useMemo(() => {
    const seg = selectedDoctor?.territory_segment ?? 'C'
    const days = seg === 'A' ? 14 : seg === 'B' ? 21 : 30
    const pickFirst = [...selectedProducts][0]
    const prodLabel =
      products.find((p) => p.id === pickFirst)?.brand_name ??
      (pickFirst ? 'Portfolio SKU' : '—')
    const pharmacyName = pharmacyVisitDetailQ.data?.customers?.name ?? 'Linked pharmacy'

    const focusMsg =
      keyMessage === 'efficacy'
        ? 'Reaffirm onset / clinical differentiation vs incumbent.'
        : keyMessage === 'safety'
          ? 'Double-down on tolerability profile & monitoring simplicity.'
          : keyMessage === 'price_value'
            ? 'Bridge shelf economics with adherence upside.'
            : keyMessage === 'new_campaign'
              ? 'Bring evidence tile + campaign dosing cheat-sheet.'
              : keyMessage === 'patient_profile'
                ? 'Segment ideal responders — tighten eligibility narrative.'
                : 'Continue disciplined detailing cadence.'

    const objectionFollow =
      objectionRaised && objectionType
        ? `${objectionType.replace(/_/g, ' ')} — ${objectionNotes || 'capture detail next touch'}`
        : null

    return {
      next_visit_days: days,
      focus_product_id: pickFirst ?? null,
      focus_product_label: prodLabel,
      key_message_hint: focusMsg,
      pharmacy_to_check: pharmacyName,
      objection_to_address: objectionFollow,
      territory_segment: seg,
      commitment_summary: commitment.replace(/_/g, ' '),
      feedback_summary: feedbackType,
    }
  }, [
    selectedDoctor?.territory_segment,
    selectedProducts,
    products,
    pharmacyVisitDetailQ.data?.customers?.name,
    keyMessage,
    objectionRaised,
    objectionType,
    objectionNotes,
    commitment,
    feedbackType,
  ])

  const submit = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error('Sign in required.')
      const gate = gateQ.data
      if (!gate?.ok || !gate.pharmacy_visit_id) throw new Error('Pharmacy-first gate closed.')
      if (!facilityId || !doctorId) throw new Error('Select facility and doctor.')
      if (!commitment) throw new Error('Commitment is mandatory.')
      if (commitment === 'no_commitment' && !commitmentReason.trim()) {
        throw new Error('Reason required when no commitment is recorded.')
      }
      if (!feedbackType) throw new Error('Feedback is mandatory.')
      if (feedbackType === 'concern' && !feedbackConcernAxis) {
        throw new Error('Pick a concern axis.')
      }
      if (selectedProducts.size === 0) throw new Error('Select at least one product.')
      if (coachMode) {
        if (!coachedRepId) throw new Error('Select the rep you are coaching.')
      }

      const geo = await captureSubmitCoordinates()

      const payload = {
        facility_id: facilityId,
        doctor_id: doctorId,
        pharmacy_smart_visit_id: gate.pharmacy_visit_id,
        profile_id: user.id,
        visit_started_at: visitAnchorIsoRef.current,
        submit_latitude: geo?.lat ?? null,
        submit_longitude: geo?.lng ?? null,
        coaching_subject_profile_id: coachMode ? coachedRepId : null,
        manager_coaching_scores: coachMode
          ? ({
              detailing_skills: coachDetailing,
              battlecard_usage: coachBattlecard,
              commitment_securing: coachCommitment,
              notes: coachNotes.trim() || null,
            } as unknown as Json)
          : null,
        products_detailed: [...selectedProducts].map((id) => ({
          product_id: id,
          oos_at_pharmacy: oosIds.has(id),
        })) as unknown as Json,
        key_message: { theme: keyMessage, notes: keyNotes.trim() || null } as unknown as Json,
        objection_handling: {
          raised: objectionRaised,
          type: objectionRaised ? objectionType : null,
          notes: objectionNotes.trim() || null,
        } as unknown as Json,
        commitment: {
          type: commitment,
          no_commitment_reason:
            commitment === 'no_commitment' ? commitmentReason.trim() : null,
        } as unknown as Json,
        feedback: {
          type: feedbackType,
          concern_axis: feedbackType === 'concern' ? feedbackConcernAxis : null,
          notes: feedbackNotes.trim() || null,
        } as unknown as Json,
        next_visit_plan: nextVisitPlan as unknown as Json,
      }

      const { error } = await supabase.from('crm_doctor_smart_visits').insert(payload)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Doctor visit logged.')
      void qc.invalidateQueries({ queryKey: ['crm'] })
      setStep(0)
      setFacilityId('')
      visitAnchorIsoRef.current = null
      setDoctorId('')
      setSelectedProducts(new Set())
      setKeyMessage('')
      setKeyNotes('')
      setObjectionRaised(null)
      setObjectionType('')
      setObjectionNotes('')
      setCommitment('')
      setCommitmentReason('')
      setFeedbackType('')
      setFeedbackConcernAxis('')
      setFeedbackNotes('')
      setBattleFocusId(null)
      setObjectionDialogOpen(false)
      visitAnchorIsoRef.current = null
      setCoachMode(false)
      setCoachedRepId('')
      setCoachDetailing(3)
      setCoachBattlecard(3)
      setCoachCommitment(3)
      setCoachNotes('')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const gateBlocked = !!facilityId && gateQ.data && gateQ.data.ok === false

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div
        className={cn(
          'relative overflow-hidden rounded-3xl border border-white/10',
          'bg-gradient-to-br from-indigo-950 via-slate-950 to-zinc-950',
          'shadow-[0_0_90px_-24px_rgba(129,140,248,0.65)] text-white',
        )}
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(52,211,153,0.1),transparent_55%)] pointer-events-none" />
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
              <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-emerald-400/90">
                Pharmacy-first detailing
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight">Doctor smart visit</h1>
              <p className="mt-2 text-sm text-white/75 max-w-xl leading-relaxed">
                Eight-screen clinical flow — blocked until a pharmacy audit exists at this facility within{' '}
                <strong className="text-white">8 hours</strong>.
              </p>
            </div>
            <Link to="/crm/smart-visits/pharmacy">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="border-white/20 bg-white/10 text-white hover:bg-white/15"
              >
                Open pharmacy flow
              </Button>
            </Link>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STEPS.map((label, i) => (
              <span
                key={label}
                className={cn(
                  'rounded-full px-3 py-1 text-[11px] font-medium border',
                  i === step
                    ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-50'
                    : 'border-white/10 text-white/40',
                )}
              >
                {i + 1}. {label}
              </span>
            ))}
          </div>

          {coachEligible ? (
            <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-br from-amber-950/50 to-black/30 p-4 sm:p-5 space-y-4 ring-1 ring-amber-400/15">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-amber-200/90">
                    Coach mode
                  </p>
                  <p className="text-xs text-white/60 mt-1 max-w-md">
                    Score a joint visit — Detailing skills, Battlecard usage, and Commitment securing (1–5). The
                    submitter stays your manager account; pick the rep you are coaching.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[11px] text-white/50">Off</span>
                  <Switch
                    checked={coachMode}
                    onCheckedChange={(v) => {
                      setCoachMode(v)
                      if (!v) setCoachedRepId('')
                    }}
                    aria-label="Toggle coach mode"
                    className="data-[state=checked]:bg-amber-500"
                  />
                  <span className="text-[11px] text-amber-100/90">On</span>
                </div>
              </div>
              {coachMode ? (
                <div className="space-y-4 pt-1 border-t border-amber-400/20">
                  <div className="space-y-1.5">
                    <Label className="text-[11px] text-amber-100/85">Rep being coached</Label>
                    <select
                      value={coachedRepId}
                      onChange={(e) => setCoachedRepId(e.target.value)}
                      className="w-full rounded-lg border border-amber-500/25 bg-black/40 px-3 py-2 text-sm text-white"
                    >
                      <option value="">Select rep…</option>
                      {(coachedTeamQ.data ?? []).map((r) => (
                        <option key={r.id} value={r.id} className="text-black">
                          {r.full_name ?? r.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                    {coachedTeamQ.data?.length === 0 ? (
                      <p className="text-[11px] text-amber-200/70">
                        No team reps found. Link reps to you via Admin → Users (Field manager) or ask operations to
                        set <code className="text-amber-100/90">field_manager_profile_id</code>.
                      </p>
                    ) : null}
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-white/70">
                        <span>Detailing skills</span>
                        <span className="tabular-nums font-semibold text-amber-100">{coachDetailing}/5</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        step={1}
                        value={coachDetailing}
                        onChange={(e) => setCoachDetailing(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-white/70">
                        <span>Battlecard usage</span>
                        <span className="tabular-nums font-semibold text-amber-100">{coachBattlecard}/5</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        step={1}
                        value={coachBattlecard}
                        onChange={(e) => setCoachBattlecard(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-white/70">
                        <span>Commitment securing</span>
                        <span className="tabular-nums font-semibold text-amber-100">{coachCommitment}/5</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={5}
                        step={1}
                        value={coachCommitment}
                        onChange={(e) => setCoachCommitment(Number(e.target.value))}
                        className="w-full accent-amber-400"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-amber-100/85">Coach notes (optional)</Label>
                    <Textarea
                      rows={2}
                      value={coachNotes}
                      onChange={(e) => setCoachNotes(e.target.value)}
                      className="bg-black/35 border-amber-500/25 text-white text-sm"
                      placeholder="Observations for HR / PM follow-up…"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="rounded-2xl border border-white/10 bg-black/30 p-5 sm:p-6 backdrop-blur-md min-h-[300px]">
            {facilitiesQ.isLoading ? (
              <div className="flex justify-center py-16">
                <Spinner size="md" />
              </div>
            ) : facilitiesQ.error ? (
              <p className="text-sm text-rose-300">{getErrorMessage(facilitiesQ.error)}</p>
            ) : step === 0 ? (
              <div className="space-y-4">
                <p className="text-xs text-white/55 uppercase tracking-wide">Facility selection</p>
                <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {(facilitiesQ.data ?? []).map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        onClick={() => {
                          visitAnchorIsoRef.current = null
                          setFacilityId(f.id)
                        }}
                        className={cn(
                          'w-full rounded-xl border px-4 py-3 text-left transition-colors',
                          facilityId === f.id
                            ? 'border-emerald-400/55 bg-emerald-500/15'
                            : 'border-white/15 bg-white/[0.05] hover:bg-white/[0.09]',
                        )}
                      >
                        <p className="font-medium">{f.name}</p>
                        <p className="text-xs text-white/55 mt-1">
                          {[f.territory_zone, TERRITORY_LABEL[f.territory_segment]].join(' · ')}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>

                {!facilityId ? (
                  <p className="text-xs text-white/45">
                    Pick a compound to evaluate pharmacy-first readiness.
                  </p>
                ) : gateQ.isFetching ? (
                  <div className="flex items-center gap-2 text-xs text-white/65 py-2">
                    <Spinner size="sm" />
                    Checking pharmacy audit window…
                  </div>
                ) : gateBlocked ? (
                  <div
                    className="rounded-xl border border-rose-500/45 bg-rose-500/10 p-4 flex gap-3 text-sm text-rose-50"
                    role="alert"
                  >
                    <ShieldAlert className="w-6 h-6 shrink-0 text-rose-400" aria-hidden />
                    <div>
                      <p className="font-semibold text-white">Doctor visit blocked</p>
                      <p className="mt-1 text-white/85">
                        {gateQ.data?.blocked_reason ??
                          'Please complete the attached pharmacy visit before visiting the doctor.'}
                      </p>
                      <Link to="/crm/smart-visits/pharmacy" className="inline-block mt-3">
                        <Button size="sm" variant="secondary" type="button">
                          Run pharmacy visit
                        </Button>
                      </Link>
                    </div>
                  </div>
                ) : gateQ.data?.ok ? (
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Button type="button" onClick={() => setStep(1)}>
                      Continue to doctors
                    </Button>
                    <p className="text-[11px] text-emerald-300/90 flex items-center gap-2">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden />
                      Gate valid until{' '}
                      {(() => {
                        try {
                          return new Date(
                            gateQ.data.gate_expires_at as unknown as string,
                          ).toLocaleString()
                        } catch {
                          return String(gateQ.data.gate_expires_at)
                        }
                      })()}
                    </p>
                  </div>
                ) : null}
              </div>
            ) : step === 1 ? (
              <div className="space-y-4">
                <div className="flex justify-between gap-2 flex-wrap">
                  <div>
                    <p className="text-xs text-white/55">Select doctor</p>
                    <p className="font-semibold">{selectedFacility?.name}</p>
                  </div>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(0)}>
                    Back
                  </Button>
                </div>
                {doctorsQ.isLoading ? (
                  <Spinner size="md" />
                ) : (
                  <ul className="space-y-2">
                    {(doctorsQ.data ?? []).map((d) => (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => {
                            visitAnchorIsoRef.current = new Date().toISOString()
                            setDoctorId(d.id)
                            setStep(2)
                          }}
                          className="w-full rounded-xl border border-white/15 bg-white/[0.05] px-4 py-3 text-left"
                        >
                          <p className="font-medium">{d.display_name}</p>
                          <p className="text-xs text-white/55 mt-1">
                            {d.specialty || 'Specialty —'}
                            {' · '}
                            {TERRITORY_LABEL[d.territory_segment]}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {doctorsQ.data?.length === 0 ? (
                  <p className="text-sm text-white/55">No doctors configured for this facility.</p>
                ) : null}
              </div>
            ) : step === 2 ? (
              <div className="space-y-4">
                <div className="flex justify-between flex-wrap gap-2">
                  <p className="text-xs text-white/55 uppercase tracking-wide">Products detailed</p>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
                    Back
                  </Button>
                </div>
                {productsQ.isLoading ? (
                  <Spinner size="md" />
                ) : (
                  <ul className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                    {products.map((p, idx) => {
                      const checked = selectedProducts.has(p.id)
                      const warn = oosIds.has(p.id)
                      const star = isPriorityProduct(p, idx)
                      return (
                        <li key={p.id}>
                          <label
                            className={cn(
                              'flex items-start gap-3 rounded-xl border px-3 py-2.5 cursor-pointer',
                              warn
                                ? 'border-amber-400/50 bg-amber-500/10'
                                : 'border-white/12 bg-white/[0.03]',
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedProducts((prev) => {
                                  const n = new Set(prev)
                                  if (n.has(p.id)) n.delete(p.id)
                                  else n.add(p.id)
                                  return n
                                })
                              }
                            />
                            <div>
                              <p className="text-sm font-medium">
                                {p.brand_name}
                                {star ? <span className="ml-2 text-amber-400">★</span> : null}
                              </p>
                              {warn ? (
                                <p className="text-[11px] text-amber-200 mt-1">
                                  OOS signal from latest pharmacy audit — coordinate pull-through carefully.
                                </p>
                              ) : null}
                            </div>
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <Button type="button" onClick={() => setStep(3)} disabled={selectedProducts.size === 0}>
                  Next
                </Button>
              </div>
            ) : step === 3 ? (
              <div className="space-y-5">
                <div className="flex justify-between flex-wrap gap-2 items-center">
                  <p className="text-xs text-white/55 uppercase tracking-wide">Key message delivered</p>
                  <div className="flex flex-wrap items-center gap-2 justify-end">
                    {battlecardFocus?.training_video_url?.trim() && battlecardFocus.id ? (
                      <BattlecardRefresherPiP
                        title={`${battleFocusLabel} refresher`}
                        trainingRaw={battlecardFocus.training_video_url.trim()}
                        battlecardId={battlecardFocus.id}
                        employeeId={payrollEmp?.id ?? null}
                        prefetchedSrc={refresherPrefetchQ.data ?? null}
                      />
                    ) : null}
                    <Button type="button" variant="ghost" size="sm" onClick={() => setStep(2)}>
                      Back
                    </Button>
                  </div>
                </div>

                {selectedProducts.size > 1 ? (
                  <div className="space-y-1.5">
                    <Label className="text-[11px] text-cyan-200/90 uppercase tracking-wider">Battlecard product</Label>
                    <select
                      value={battleFocusId ?? ''}
                      onChange={(e) => setBattleFocusId(e.target.value || null)}
                      className="w-full rounded-lg border border-cyan-500/25 bg-black/40 px-3 py-2 text-sm text-white"
                    >
                      {[...selectedProducts].map((id) => (
                        <option key={id} value={id} className="text-black">
                          {products.find((p) => p.id === id)?.brand_name ?? id}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {battlecardsQ.isLoading ? (
                  <p className="text-xs text-white/45">Syncing battlecard…</p>
                ) : battlecardFocus?.hook_text?.trim() ? (
                  <BattlecardHookCard hook={battlecardFocus.hook_text.trim()} productLabel={battleFocusLabel} />
                ) : (
                  <div className="rounded-xl border border-dashed border-white/12 bg-black/25 px-4 py-6 text-center text-xs text-white/45 leading-relaxed">
                    No battlecard hook published for <span className="text-white/70">{battleFocusLabel}</span>. Continue with
                    your pillar notes below — HQ can publish strips in Admin → Battlecards.
                  </div>
                )}

                <BattlecardClinicalCard lines={parseClinicalProofLines(battlecardFocus?.clinical_proof_points ?? null)} />

                {battlecardFocus?.competitor_weaknesses?.trim() ? (
                  <div className="rounded-xl border border-violet-500/25 bg-gradient-to-br from-violet-950/40 to-black/50 p-4 ring-1 ring-violet-400/15">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-200/85 mb-2">
                      Competitor weaknesses
                    </p>
                    <p className="text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap">
                      {battlecardFocus.competitor_weaknesses.trim()}
                    </p>
                  </div>
                ) : null}

                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4 space-y-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/45">Your delivery pillar</p>
                  <select
                    value={keyMessage}
                    onChange={(e) => setKeyMessage(e.target.value as typeof keyMessage)}
                    className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                  >
                    <option value="" className="text-black">
                      Select pillar…
                    </option>
                    {KEY_MESSAGE_OPTIONS.map((k) => (
                      <option key={k} value={k} className="text-black">
                        {k.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                  <div className="space-y-1">
                    <Label className="text-xs text-white/65">Notes (optional)</Label>
                    <Textarea
                      rows={3}
                      value={keyNotes}
                      onChange={(e) => setKeyNotes(e.target.value)}
                      className="bg-white/10 border-white/20 text-white"
                      placeholder="Capture how you landed the hook / proof in conversation…"
                    />
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <Button type="button" disabled={!keyMessage} onClick={() => setStep(4)}>
                    Next
                  </Button>
                </div>
              </div>
            ) : step === 4 ? (
              <div className="space-y-4">
                <div className="flex justify-between flex-wrap gap-2 items-center">
                  <p className="text-xs text-white/55 uppercase tracking-wide">Objection handling</p>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setStep(3)}>
                    Back
                  </Button>
                </div>
                <div className="flex gap-4 text-sm">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={objectionRaised === true}
                      onChange={() => {
                        setObjectionRaised(true)
                        setObjectionType('')
                      }}
                    />
                    Yes
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      checked={objectionRaised === false}
                      onChange={() => {
                        setObjectionRaised(false)
                        setObjectionType('')
                        setObjectionDialogOpen(false)
                      }}
                    />
                    No
                  </label>
                </div>
                {objectionRaised ? (
                  <>
                    <select
                      value={objectionType}
                      onChange={(e) => setObjectionType(e.target.value as typeof objectionType)}
                      className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                    >
                      <option value="" className="text-black">
                        Objection…
                      </option>
                      {OBJECTION_TYPES.map((o) => (
                        <option key={o} value={o} className="text-black">
                          {o.replace(/_/g, ' ')}
                        </option>
                      ))}
                    </select>
                    {objectionType && scriptedRebuttal ? (
                      <div className="rounded-xl border border-amber-400/35 bg-gradient-to-br from-amber-950/50 to-black/40 p-4 ring-1 ring-amber-400/20">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-200/90 mb-2">
                          PM Bible · suggested rebuttal
                        </p>
                        <p className="text-sm text-white leading-relaxed">{scriptedRebuttal}</p>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="mt-3 bg-white/15 border-white/10 text-white hover:bg-white/25"
                          onClick={() => setObjectionDialogOpen(true)}
                        >
                          Expand objection helper
                        </Button>
                      </div>
                    ) : objectionType && objectionRaised ? (
                      <p className="text-[11px] text-white/45">
                        No scripted line for “{objectionType.replace(/_/g, ' ')}” yet — rely on notes & escalate if stuck.
                      </p>
                    ) : null}
                  </>
                ) : null}
                <div className="space-y-1">
                  <Label className="text-xs text-white/65">Notes</Label>
                  <Textarea
                    rows={3}
                    value={objectionNotes}
                    onChange={(e) => setObjectionNotes(e.target.value)}
                    className="bg-white/10 border-white/20 text-white"
                  />
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    disabled={objectionRaised === null || (objectionRaised === true && !objectionType)}
                    onClick={() => setStep(5)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            ) : step === 5 ? (
              <div className="space-y-4">
                <p className="text-xs text-white/55 uppercase tracking-wide">Commitment (mandatory)</p>
                <select
                  value={commitment}
                  onChange={(e) => setCommitment(e.target.value as typeof commitment)}
                  className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                >
                  <option value="" className="text-black">
                    Select commitment…
                  </option>
                  {COMMITMENT_TYPES.map((c) => (
                    <option key={c} value={c} className="text-black">
                      {c.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
                {commitment === 'no_commitment' ? (
                  <div className="space-y-1">
                    <Label className="text-xs text-rose-200">Reason required</Label>
                    <Textarea
                      rows={3}
                      value={commitmentReason}
                      onChange={(e) => setCommitmentReason(e.target.value)}
                      className="bg-rose-950/40 border-rose-400/35 text-white"
                    />
                  </div>
                ) : null}
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setStep(4)}>
                    Back
                  </Button>
                  <Button type="button" disabled={!commitment} onClick={() => setStep(6)}>
                    Next
                  </Button>
                </div>
              </div>
            ) : step === 6 ? (
              <div className="space-y-4">
                <p className="text-xs text-white/55 uppercase tracking-wide">Feedback (mandatory)</p>
                <select
                  value={feedbackType}
                  onChange={(e) => setFeedbackType(e.target.value as typeof feedbackType)}
                  className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                >
                  <option value="" className="text-black">
                    Feedback type…
                  </option>
                  {FEEDBACK_TYPES.map((f) => (
                    <option key={f} value={f} className="text-black">
                      {f}
                    </option>
                  ))}
                </select>
                {feedbackType === 'concern' ? (
                  <select
                    value={feedbackConcernAxis}
                    onChange={(e) =>
                      setFeedbackConcernAxis(e.target.value as typeof feedbackConcernAxis)
                    }
                    className="w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white"
                  >
                    <option value="" className="text-black">
                      Concern axis…
                    </option>
                    {CONCERN_AXES.map((c) => (
                      <option key={c} value={c} className="text-black">
                        {c}
                      </option>
                    ))}
                  </select>
                ) : null}
                <div className="space-y-1">
                  <Label className="text-xs text-white/65">Notes</Label>
                  <Textarea
                    rows={3}
                    value={feedbackNotes}
                    onChange={(e) => setFeedbackNotes(e.target.value)}
                    className="bg-white/10 border-white/20 text-white"
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="ghost" onClick={() => setStep(5)}>
                    Back
                  </Button>
                  <Button type="button" disabled={!feedbackType} onClick={() => setStep(7)}>
                    Next
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <p className="text-xs text-white/55 uppercase tracking-wide">
                  Next visit plan (auto-generated)
                </p>
                <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-4 space-y-2 text-sm">
                  <p>
                    <strong className="text-emerald-100">Next visit:</strong>{' '}
                    <span className="tabular-nums">{nextVisitPlan.next_visit_days} days</span>
                  </p>
                  <p>
                    <strong className="text-emerald-100">Focus product:</strong>{' '}
                    {nextVisitPlan.focus_product_label}
                  </p>
                  <p>
                    <strong className="text-emerald-100">Key message:</strong> {nextVisitPlan.key_message_hint}
                  </p>
                  <p>
                    <strong className="text-emerald-100">Pharmacy to check:</strong>{' '}
                    {nextVisitPlan.pharmacy_to_check}
                  </p>
                  {nextVisitPlan.objection_to_address ? (
                    <p>
                      <strong className="text-emerald-100">Objection to address:</strong>{' '}
                      {nextVisitPlan.objection_to_address}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="ghost" onClick={() => setStep(6)}>
                    Back
                  </Button>
                  <Button
                    type="button"
                    disabled={submit.isPending}
                    className="bg-gradient-to-r from-emerald-400 to-teal-500 text-black font-semibold border-0"
                    onClick={() => submit.mutate()}
                  >
                    {submit.isPending ? 'Submitting…' : 'Submit visit'}
                  </Button>
                </div>
              </div>
            )}
          </div>

          <Dialog open={objectionDialogOpen} onOpenChange={setObjectionDialogOpen}>
            <DialogContent className="max-w-lg border border-cyan-500/20 bg-gradient-to-br from-zinc-950 via-zinc-900 to-neutral-950 text-white shadow-[0_0_80px_-16px_rgba(56,189,248,0.45)] ring-1 ring-cyan-500/15 sm:max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-white tracking-tight text-lg">
                  Objection helper ·{' '}
                  <span className="text-cyan-300 capitalize">{objectionType ? objectionType.replace(/_/g, ' ') : ''}</span>
                </DialogTitle>
                <DialogDescription className="text-zinc-400">
                  PM Bible battlecard · <span className="text-white/90">{battleFocusLabel}</span>
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-xl border border-amber-400/30 bg-black/55 p-5 text-[15px] leading-relaxed text-zinc-100 min-h-[100px] shadow-inner shadow-black/60">
                {scriptedRebuttal ?? (
                  <span className="text-zinc-500 text-sm">No scripted rebuttal for this objection.</span>
                )}
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  className="bg-cyan-500/90 text-black hover:bg-cyan-400 font-semibold"
                  onClick={() => setObjectionDialogOpen(false)}
                >
                  Done
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </div>
  )
}
