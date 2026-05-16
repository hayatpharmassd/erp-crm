import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Calendar, Save, Stethoscope } from 'lucide-react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import ProductTalkingPointsPanel from '@/components/products/ProductTalkingPointsPanel'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { useCrmDoctor, useCrmDoctorMutations } from '@/modules/hife/useCrmDoctors'
import { useCrmReferenceLists } from '@/modules/hife/useCrmReferenceLists'
import { useLtrProducts } from '@/modules/hife/useLtrProducts'
import { useProductDetail } from '@/modules/hife/useProductDetail'
import {
  type CrmDoctor,
  type CrmDoctorUpdate,
  type CrmTerritorySegment,
  crmDoctorDisplayName,
  effectiveDoctorClassification,
} from '@/modules/hife/crmDoctorTypes'
import {
  computeDoctorAutoClassification,
  segmentBadgeVariant,
} from '@/modules/hife/doctorClassification'
import { canManageDoctorClassification } from '@/modules/hife/hifeCrmAccess'
import { productTalkingPoints } from '@/lib/productTalkingPoints'
import { useAuth } from '@/hooks/useAuth'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { getErrorMessage, cn } from '@/lib/utils'

const selectCls =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function emptyToNull(v: string): string | null {
  const t = v.trim()
  return t.length > 0 ? t : null
}

function parseOptionalNumber(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function Field({
  label,
  children,
  className,
}: {
  label: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  )
}

function RefSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: string[]
  onChange: (v: string) => void
}) {
  return (
    <Field label={label}>
      <select className={selectCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  )
}

export default function CrmDoctorProfilePage() {
  const { doctorId } = useParams<{ doctorId: string }>()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const canOverrideClass = canManageDoctorClassification(effectiveRole)

  const { data: doctor, isLoading, error } = useCrmDoctor(doctorId)
  const { data: refLists } = useCrmReferenceLists()
  const { data: ltrProducts = [] } = useLtrProducts()
  const { updateDoctor } = useCrmDoctorMutations(doctorId)

  const [draft, setDraft] = useState<CrmDoctor | null>(null)
  const [visitDate, setVisitDate] = useState('')
  const [visitSatisfaction, setVisitSatisfaction] = useState('')
  const [selectedProductId, setSelectedProductId] = useState<string>('')

  useEffect(() => {
    if (doctor) {
      setDraft(doctor)
      setVisitDate(doctor.last_contact_date ?? '')
      setVisitSatisfaction(
        doctor.satisfaction_score != null ? String(doctor.satisfaction_score) : '',
      )
    }
  }, [doctor])

  useEffect(() => {
    if (!selectedProductId && ltrProducts[0]?.id) {
      setSelectedProductId(ltrProducts[0].id)
    }
  }, [ltrProducts, selectedProductId])

  const { data: detailProduct } = useProductDetail(selectedProductId || undefined, Boolean(selectedProductId))
  const talkingPoints = useMemo(
    () => (detailProduct ? productTalkingPoints(detailProduct) : []),
    [detailProduct],
  )

  const effectiveSeg = draft ? effectiveDoctorClassification(draft) : 'C'
  const previewAuto = draft
    ? computeDoctorAutoClassification(draft.monthly_patient_volume, draft.potential_score)
    : 'C'

  const patch = (p: CrmDoctorUpdate) => {
    if (!draft) return
    setDraft({ ...draft, ...p })
  }

  const saveProfile = useMutation({
    mutationFn: async () => {
      if (!draft || !doctorId) return
      const { id: _id, auto_classification: _a, created_at: _c, updated_at: _u, created_by_profile_id: _cb, ...rest } = draft
      await updateDoctor.mutateAsync({ id: doctorId, ...rest })
    },
    onSuccess: () => toast.success('Doctor profile saved.'),
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const saveVisit = useMutation({
    mutationFn: async () => {
      if (!doctorId) return
      await updateDoctor.mutateAsync({
        id: doctorId,
        last_contact_date: emptyToNull(visitDate),
        satisfaction_score: parseOptionalNumber(visitSatisfaction),
      })
    },
    onSuccess: () => toast.success('Visit logged.'),
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  if (isLoading) {
    return (
      <HifeCrmGate>
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      </HifeCrmGate>
    )
  }

  if (error || !doctor || !draft) {
    return (
      <HifeCrmGate>
        <p className="text-sm text-destructive">{error ? getErrorMessage(error) : 'Doctor not found.'}</p>
      </HifeCrmGate>
    )
  }

  const refs = refLists ?? {
    medical_specialty: [],
    major_tribe: [],
    major_county: [],
    workplace_type: [],
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-4xl">
        <div>
          <Link
            to="/crm/doctors"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-3"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden />
            Doctor CRM
          </Link>
          <div className="flex flex-wrap items-start gap-3">
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
              <Stethoscope className="w-6 h-6 text-primary" aria-hidden />
              {crmDoctorDisplayName(draft)}
            </h1>
            <Badge label={`Tier ${effectiveSeg}`} variant={segmentBadgeVariant(effectiveSeg)} />
            {draft.manual_classification_override && (
              <span className="text-[11px] text-muted-foreground">Manager override active</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Auto tier {previewAuto} from volume / potential · Updated {new Date(draft.updated_at).toLocaleString()}
          </p>
        </div>

        {/* Post-visit quick capture */}
        <section className="rounded-xl border border-primary/25 bg-primary/5 p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-primary" aria-hidden />
            <h2 className="text-sm font-semibold">After your visit</h2>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Last contact date">
              <Input type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} />
            </Field>
            <Field label="Satisfaction score (1–5)">
              <Input
                type="number"
                min={1}
                max={5}
                step={1}
                placeholder="Optional"
                value={visitSatisfaction}
                onChange={(e) => setVisitSatisfaction(e.target.value)}
              />
            </Field>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void saveVisit.mutate()}
            disabled={saveVisit.isPending}
          >
            <Save className="w-4 h-4 mr-1.5" aria-hidden />
            Log visit
          </Button>
        </section>

        {/* Marketing & detailing */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Marketing &amp; detailing</h2>
          <p className="text-xs text-muted-foreground">
            Pick an LTR SKU for talking points and regulatory confidence before you detail this HCP.
          </p>
          {ltrProducts.length === 0 ? (
            <p className="text-sm text-muted-foreground rounded-lg border border-dashed border-border p-4">
              No LTR products in the registry. Add SKUs under CRM → Product registry.
            </p>
          ) : (
            <>
              <select
                className={selectCls}
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
              >
                {ltrProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.brand_name}
                    {p.generic_name ? ` (${p.generic_name})` : ''}
                  </option>
                ))}
              </select>
              {detailProduct && (
                <ProductTalkingPointsPanel
                  points={talkingPoints}
                  regulatoryStatus={detailProduct.regulatory_status}
                />
              )}
            </>
          )}
        </section>

        {canOverrideClass && (
          <section className="rounded-xl border border-amber-500/30 bg-amber-50/40 dark:bg-amber-950/20 p-4 space-y-3">
            <h2 className="text-sm font-semibold">Manager classification override</h2>
            <Field label="Manual tier (blank = use auto)">
              <select
                className={selectCls}
                value={draft.manual_classification_override ?? ''}
                onChange={(e) => {
                  const v = e.target.value as CrmTerritorySegment | ''
                  patch({ manual_classification_override: v ? v : null })
                }}
              >
                <option value="">Use auto ({previewAuto})</option>
                <option value="A">A — High value</option>
                <option value="B">B — Growth</option>
                <option value="C">C — Maintain</option>
              </select>
            </Field>
          </section>
        )}

        {/* Full profile — all fields optional */}
        <form
          className="space-y-8"
          onSubmit={(e) => {
            e.preventDefault()
            void saveProfile.mutate()
          }}
        >
          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Demographics</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Salutation">
                <Input value={draft.salutation ?? ''} onChange={(e) => patch({ salutation: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Preferred name">
                <Input value={draft.preferred_name ?? ''} onChange={(e) => patch({ preferred_name: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="First name">
                <Input value={draft.first_name ?? ''} onChange={(e) => patch({ first_name: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Middle name">
                <Input value={draft.middle_name ?? ''} onChange={(e) => patch({ middle_name: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Last name">
                <Input value={draft.last_name ?? ''} onChange={(e) => patch({ last_name: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Gender">
                <Input value={draft.gender ?? ''} onChange={(e) => patch({ gender: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Date of birth">
                <Input type="date" value={draft.date_of_birth ?? ''} onChange={(e) => patch({ date_of_birth: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="National ID">
                <Input value={draft.national_id ?? ''} onChange={(e) => patch({ national_id: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Phone (primary)">
                <Input value={draft.phone_primary ?? ''} onChange={(e) => patch({ phone_primary: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Phone (secondary)">
                <Input value={draft.phone_secondary ?? ''} onChange={(e) => patch({ phone_secondary: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Email">
                <Input type="email" value={draft.email ?? ''} onChange={(e) => patch({ email: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="WhatsApp">
                <Input value={draft.whatsapp ?? ''} onChange={(e) => patch({ whatsapp: emptyToNull(e.target.value) })} />
              </Field>
              <RefSelect label="Tribe" value={draft.tribe ?? ''} options={refs.major_tribe} onChange={(v) => patch({ tribe: emptyToNull(v) })} />
              <RefSelect label="County" value={draft.county ?? ''} options={refs.major_county} onChange={(v) => patch({ county: emptyToNull(v) })} />
              <Field label="Sub-county">
                <Input value={draft.sub_county ?? ''} onChange={(e) => patch({ sub_county: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="City / town">
                <Input value={draft.city_town ?? ''} onChange={(e) => patch({ city_town: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Physical address" className="sm:col-span-2">
                <Input value={draft.physical_address ?? ''} onChange={(e) => patch({ physical_address: emptyToNull(e.target.value) })} />
              </Field>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Professional</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <RefSelect
                label="Medical specialty"
                value={draft.medical_specialty ?? ''}
                options={refs.medical_specialty}
                onChange={(v) => patch({ medical_specialty: emptyToNull(v) })}
              />
              <Field label="Sub-specialty">
                <Input value={draft.sub_specialty ?? ''} onChange={(e) => patch({ sub_specialty: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Qualification">
                <Input value={draft.qualification ?? ''} onChange={(e) => patch({ qualification: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="License number">
                <Input value={draft.license_number ?? ''} onChange={(e) => patch({ license_number: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Medical council registration">
                <Input
                  value={draft.medical_council_registration ?? ''}
                  onChange={(e) => patch({ medical_council_registration: emptyToNull(e.target.value) })}
                />
              </Field>
              <Field label="Years in practice">
                <Input
                  type="number"
                  value={draft.years_in_practice != null ? String(draft.years_in_practice) : ''}
                  onChange={(e) => patch({ years_in_practice: parseOptionalNumber(e.target.value) })}
                />
              </Field>
              <Field label="Languages spoken" className="sm:col-span-2">
                <Input value={draft.languages_spoken ?? ''} onChange={(e) => patch({ languages_spoken: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Professional notes" className="sm:col-span-2">
                <Input value={draft.professional_notes ?? ''} onChange={(e) => patch({ professional_notes: emptyToNull(e.target.value) })} />
              </Field>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Workplace</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Workplace name">
                <Input value={draft.workplace_name ?? ''} onChange={(e) => patch({ workplace_name: emptyToNull(e.target.value) })} />
              </Field>
              <RefSelect
                label="Workplace type"
                value={draft.workplace_type ?? ''}
                options={refs.workplace_type}
                onChange={(v) => patch({ workplace_type: emptyToNull(v) })}
              />
              <Field label="Workplace address" className="sm:col-span-2">
                <Input value={draft.workplace_address ?? ''} onChange={(e) => patch({ workplace_address: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Workplace phone">
                <Input value={draft.workplace_phone ?? ''} onChange={(e) => patch({ workplace_phone: emptyToNull(e.target.value) })} />
              </Field>
              <Field label="Department">
                <Input value={draft.department ?? ''} onChange={(e) => patch({ department: emptyToNull(e.target.value) })} />
              </Field>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Metrics</h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Monthly patient volume">
                <Input
                  type="number"
                  value={draft.monthly_patient_volume != null ? String(draft.monthly_patient_volume) : ''}
                  onChange={(e) => patch({ monthly_patient_volume: parseOptionalNumber(e.target.value) })}
                />
              </Field>
              <Field label="Potential score (0–10)">
                <Input
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  value={draft.potential_score != null ? String(draft.potential_score) : ''}
                  onChange={(e) => patch({ potential_score: parseOptionalNumber(e.target.value) })}
                />
              </Field>
              <Field label="Next follow-up">
                <Input
                  type="date"
                  value={draft.next_follow_up_date ?? ''}
                  onChange={(e) => patch({ next_follow_up_date: emptyToNull(e.target.value) })}
                />
              </Field>
              <Field label="Visit notes" className="sm:col-span-2">
                <Input value={draft.visit_notes ?? ''} onChange={(e) => patch({ visit_notes: emptyToNull(e.target.value) })} />
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">
              Saving metrics recalculates auto tier (A when volume &gt; 100 and potential &gt; 7 by default).
            </p>
          </section>

          <Button type="submit" disabled={saveProfile.isPending}>
            <Save className="w-4 h-4 mr-1.5" aria-hidden />
            Save full profile
          </Button>
        </form>
      </div>
    </HifeCrmGate>
  )
}
