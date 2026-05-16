import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { useHifeCustomers } from './useHifeCustomers'
import {
  FIELD_VISIT_TYPE_LABELS,
  PRODUCT_CATEGORY_LABELS,
  PRODUCT_CATEGORIES_ORDER,
  pivotSummary,
  type FieldVisitFormState,
  type FieldVisitType,
  type ProductCategory,
  type SectionLetter,
  defaultFieldVisitFormState,
  mergePayloadsAfterCategoryChange,
  sectionsForVisit,
  sectionKey,
} from './fieldVisitTypes'
import type { HifeCustomerListItem } from './types'

interface FieldVisitFormProps {
  value: FieldVisitFormState
  onChange: (next: FieldVisitFormState) => void
  onSubmit: () => void
  pending?: boolean
  submitLabel?: string
  allowTypeChange?: boolean
}

function SectionFields({
  letter,
  state,
  onChange,
}: {
  letter: SectionLetter
  state: FieldVisitFormState
  onChange: (next: FieldVisitFormState) => void
}) {
  const sectionGuide = sectionsForVisit(state.visit_type, state.product_category).find((s) => s.letter === letter)
  if (!sectionGuide) return null
  const sk = sectionKey(letter)
  const payload = state[sk]

  const setField = (key: string, val: string) => {
    onChange({ ...state, [sk]: { ...payload, [key]: val } })
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{sectionGuide.objective}</p>
      {sectionGuide.fields.map((f) => (
        <div key={f.key} className="space-y-1.5">
          <Label htmlFor={`${letter}-${f.key}`}>{f.label}</Label>
          {f.multiline ? (
            <Textarea
              id={`${letter}-${f.key}`}
              rows={3}
              value={payload[f.key] ?? ''}
              onChange={(e) => setField(f.key, e.target.value)}
              placeholder={f.placeholder}
            />
          ) : (
            <Input
              id={`${letter}-${f.key}`}
              value={payload[f.key] ?? ''}
              onChange={(e) => setField(f.key, e.target.value)}
              placeholder={f.placeholder}
            />
          )}
        </div>
      ))}
    </div>
  )
}

function RetailerMarginFields({
  state,
  onChange,
}: {
  state: FieldVisitFormState
  onChange: (next: FieldVisitFormState) => void
}) {
  const set = (key: keyof FieldVisitFormState, val: string) => onChange({ ...state, [key]: val })
  return (
    <div className="rounded-lg border border-primary/25 bg-primary/5 p-4 space-y-3 mb-4">
      <p className="text-xs font-medium text-primary">Structured — margin &amp; commercial expectations</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="margin-pct">Expected margin (%)</Label>
          <Input
            id="margin-pct"
            type="number"
            step="0.1"
            min={0}
            max={100}
            value={state.retailer_margin_expectation_pct}
            onChange={(e) => set('retailer_margin_expectation_pct', e.target.value)}
            placeholder="e.g. 25"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="price-range">Fastest-moving price range</Label>
          <Input
            id="price-range"
            value={state.retailer_preferred_price_range}
            onChange={(e) => set('retailer_preferred_price_range', e.target.value)}
            placeholder="Price band that sells easiest"
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="margin-notes">Margin expectations (detail)</Label>
        <Textarea
          id="margin-notes"
          rows={2}
          value={state.retailer_margin_expectation_notes}
          onChange={(e) => set('retailer_margin_expectation_notes', e.target.value)}
          placeholder="What margin makes the product worth shelf space?"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="commercial-terms">Preferred supplier terms / commercial notes</Label>
        <Textarea
          id="commercial-terms"
          rows={2}
          value={state.retailer_commercial_terms_notes}
          onChange={(e) => set('retailer_commercial_terms_notes', e.target.value)}
          placeholder="Discounts, payment terms, MOQ"
        />
      </div>
    </div>
  )
}

function RetailerSupplierPainFields({
  state,
  onChange,
}: {
  state: FieldVisitFormState
  onChange: (next: FieldVisitFormState) => void
}) {
  const set = (key: keyof FieldVisitFormState, val: string) => onChange({ ...state, [key]: val })
  const pains: { key: keyof FieldVisitFormState; label: string; placeholder: string }[] = [
    {
      key: 'retailer_supplier_pain_delivery',
      label: 'Delivery reliability',
      placeholder: 'Delays, missed drops, lead times',
    },
    {
      key: 'retailer_supplier_pain_stockouts',
      label: 'Stock-outs',
      placeholder: 'Frequency, impact on sales',
    },
    {
      key: 'retailer_supplier_pain_payment_terms',
      label: 'Payment / credit terms',
      placeholder: 'Terms that create friction',
    },
    {
      key: 'retailer_supplier_pain_support',
      label: 'Brand / rep support',
      placeholder: 'Service standards expected',
    },
    {
      key: 'retailer_supplier_pain_other',
      label: 'Other supplier pain points',
      placeholder: 'Reasons they stop working with a supplier',
    },
  ]
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 space-y-3 mb-4">
      <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
        Structured — supplier pain points
      </p>
      {pains.map((p) => (
        <div key={String(p.key)} className="space-y-1.5">
          <Label htmlFor={String(p.key)}>{p.label}</Label>
          <Textarea
            id={String(p.key)}
            rows={2}
            value={state[p.key] as string}
            onChange={(e) => set(p.key, e.target.value)}
            placeholder={p.placeholder}
          />
        </div>
      ))}
    </div>
  )
}

function SectionAccordion({
  letter,
  title,
  open,
  onToggle,
  children,
}: {
  letter: SectionLetter
  title: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div className="rounded-xl border border-border bg-card overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
      >
        <span className="text-sm font-semibold">
          Section {letter} — {title}
        </span>
        <ChevronDown className={cn('w-4 h-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div className="px-4 pb-4 border-t border-border/80">{children}</div>}
    </div>
  )
}

function useWholesaleCustomers(enabled: boolean) {
  return useQuery({
    queryKey: ['hife', 'customers', 'wholesale'],
    enabled,
    queryFn: async (): Promise<HifeCustomerListItem[]> => {
      const { data, error } = await supabase
        .from('customers')
        .select('id, name, customer_type, territory_zone, city, crm_status, penetration_go_no_go')
        .eq('customer_type', 'wholesale')
        .is('deleted_at', null)
        .order('name')
      if (error) throw error
      return (data ?? []) as HifeCustomerListItem[]
    },
  })
}

export default function FieldVisitForm({
  value,
  onChange,
  onSubmit,
  pending,
  submitLabel = 'Save field visit',
  allowTypeChange = true,
}: FieldVisitFormProps) {
  const guides = useMemo(
    () => sectionsForVisit(value.visit_type, value.product_category),
    [value.visit_type, value.product_category],
  )
  const [openSection, setOpenSection] = useState<SectionLetter | null>('A')

  const { data: pharmacies = [] } = useHifeCustomers('pharmacy')
  const { data: clinics = [] } = useHifeCustomers('clinic')
  const { data: wholesale = [] } = useWholesaleCustomers(value.visit_type === 'distributor')

  const customerOptions = useMemo(() => {
    if (value.visit_type === 'retailer') return pharmacies
    if (value.visit_type === 'distributor') return wholesale
    if (value.visit_type === 'customer') return clinics
    return pharmacies
  }, [value.visit_type, pharmacies, clinics, wholesale])

  const set = (patch: Partial<FieldVisitFormState>) => onChange({ ...value, ...patch })

  const changeType = (t: FieldVisitType) => {
    if (t === value.visit_type) return
    onChange(
    defaultFieldVisitFormState(t, {
      product_category: value.product_category,
      visited_at: value.visited_at,
      location: value.location,
      customer_id: value.customer_id,
      strongest_quote: value.strongest_quote,
      interviewer_takeaway: value.interviewer_takeaway,
    }),
    )
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <h2 className="text-sm font-semibold">Visit header</h2>
        <p className="text-xs text-muted-foreground">
          Select the inventory category first — section A–F updates with category-focused prompts.
        </p>

        <div className="rounded-lg bg-muted/40 border border-border p-3 space-y-2">
          <div className="space-y-1.5">
            <Label htmlFor="product-category">
              Product category <span className="text-destructive">*</span>
            </Label>
            <select
              id="product-category"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              required
              value={value.product_category}
                onChange={(e) =>
                  onChange(
                    mergePayloadsAfterCategoryChange(value, e.target.value as ProductCategory),
                  )
                }
            >
              {PRODUCT_CATEGORIES_ORDER.map((c) => (
                <option key={c} value={c}>
                  {PRODUCT_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug">{pivotSummary(value.product_category)}</p>
        </div>

        {allowTypeChange && (
          <div className="space-y-1.5">
            <Label>Interview guide</Label>
            <select
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              value={value.visit_type}
              onChange={(e) => changeType(e.target.value as FieldVisitType)}
            >
              {(Object.keys(FIELD_VISIT_TYPE_LABELS) as FieldVisitType[]).map((t) => (
                <option key={t} value={t}>
                  {FIELD_VISIT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="visited-at">Interview / observation date</Label>
            <Input
              id="visited-at"
              type="date"
              value={value.visited_at}
              onChange={(e) => set({ visited_at: e.target.value })}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="visit-location">Location</Label>
            <Input
              id="visit-location"
              value={value.location}
              onChange={(e) => set({ location: e.target.value })}
              placeholder="Store, district, city"
            />
          </div>
        </div>

        {value.visit_type === 'competitor' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="comp-brand">Competitor brand</Label>
              <Input
                id="comp-brand"
                value={value.competitor_brand}
                onChange={(e) => set({ competitor_brand: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="comp-product">Product observed</Label>
              <Input
                id="comp-product"
                value={value.competitor_product}
                onChange={(e) => set({ competitor_product: e.target.value })}
              />
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="crm-customer">Link to CRM account (optional)</Label>
              <select
                id="crm-customer"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={value.customer_id}
                onChange={(e) => set({ customer_id: e.target.value })}
              >
                <option value="">— None / ad-hoc —</option>
                {customerOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.customer_type})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="participant">Participant / site label</Label>
              <Input
                id="participant"
                value={value.participant_label}
                onChange={(e) => set({ participant_label: e.target.value })}
                placeholder="If not linked to a CRM account"
              />
            </div>
          </>
        )}
      </div>

      {guides.map((g) => (
        <SectionAccordion
          key={g.letter}
          letter={g.letter}
          title={g.title}
          open={openSection === g.letter}
          onToggle={() => setOpenSection((s) => (s === g.letter ? null : g.letter))}
        >
          {value.visit_type === 'retailer' && g.letter === 'C' && (
            <RetailerMarginFields state={value} onChange={onChange} />
          )}
          {value.visit_type === 'retailer' && g.letter === 'D' && (
            <RetailerSupplierPainFields state={value} onChange={onChange} />
          )}
          <SectionFields letter={g.letter} state={value} onChange={onChange} />
        </SectionAccordion>
      ))}

      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <h2 className="text-sm font-semibold">Note-taking template (wrap-up)</h2>
        <div className="space-y-1.5">
          <Label htmlFor="quote">Strongest quote</Label>
          <Textarea
            id="quote"
            rows={2}
            value={value.strongest_quote}
            onChange={(e) => set({ strongest_quote: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="takeaway">Interviewer takeaway</Label>
          <Textarea
            id="takeaway"
            rows={3}
            value={value.interviewer_takeaway}
            onChange={(e) => set({ interviewer_takeaway: e.target.value })}
            placeholder="Most important insight from this conversation"
          />
        </div>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? 'Saving…' : submitLabel}
      </Button>
    </form>
  )
}
