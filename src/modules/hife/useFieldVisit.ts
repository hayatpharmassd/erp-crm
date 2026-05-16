import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../lib/supabase'
import { queryKeys } from '../../lib/queryKeys'
import type { FieldVisitFormState, FieldVisitType, ProductCategory, SectionPayload } from './fieldVisitTypes'
import {
  defaultFieldVisitFormState,
  sectionKey,
  sectionsForVisit,
} from './fieldVisitTypes'
import type { Json } from '../../types/database'

export interface FieldVisitRow {
  id: string
  visit_type: FieldVisitType
  product_category: ProductCategory | null
  visited_at: string
  location: string | null
  customer_id: string | null
  participant_label: string | null
  competitor_brand: string | null
  competitor_product: string | null
  section_a: Json
  section_b: Json
  section_c: Json
  section_d: Json
  section_e: Json
  section_f: Json
  retailer_margin_expectation_pct: number | null
  retailer_margin_expectation_notes: string | null
  retailer_preferred_price_range: string | null
  retailer_commercial_terms_notes: string | null
  retailer_supplier_pain_delivery: string | null
  retailer_supplier_pain_stockouts: string | null
  retailer_supplier_pain_payment_terms: string | null
  retailer_supplier_pain_support: string | null
  retailer_supplier_pain_other: string | null
  strongest_quote: string | null
  interviewer_takeaway: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

const VALID_CATEGORIES: ProductCategory[] = [
  'pharmaceuticals',
  'nutraceuticals',
  'cosmetics_skincare',
  'general_health',
]

export function normalizeProductCategory(v: string | null | undefined): ProductCategory {
  return VALID_CATEGORIES.includes(v as ProductCategory) ? (v as ProductCategory) : 'general_health'
}

function asSectionPayload(v: Json | null | undefined): SectionPayload {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const o = v as Record<string, unknown>
  const out: SectionPayload = {}
  for (const [k, val] of Object.entries(o)) {
    out[k] = val == null ? '' : String(val)
  }
  return out
}

export function rowToFormState(row: FieldVisitRow): FieldVisitFormState {
  const pc = normalizeProductCategory(row.product_category)
  const base = defaultFieldVisitFormState(row.visit_type, {
    product_category: pc,
    visited_at: row.visited_at,
    location: row.location ?? '',
    customer_id: row.customer_id ?? '',
    participant_label: row.participant_label ?? '',
    competitor_brand: row.competitor_brand ?? '',
    competitor_product: row.competitor_product ?? '',
    strongest_quote: row.strongest_quote ?? '',
    interviewer_takeaway: row.interviewer_takeaway ?? '',
    retailer_margin_expectation_pct:
      row.retailer_margin_expectation_pct != null ? String(row.retailer_margin_expectation_pct) : '',
    retailer_margin_expectation_notes: row.retailer_margin_expectation_notes ?? '',
    retailer_preferred_price_range: row.retailer_preferred_price_range ?? '',
    retailer_commercial_terms_notes: row.retailer_commercial_terms_notes ?? '',
    retailer_supplier_pain_delivery: row.retailer_supplier_pain_delivery ?? '',
    retailer_supplier_pain_stockouts: row.retailer_supplier_pain_stockouts ?? '',
    retailer_supplier_pain_payment_terms: row.retailer_supplier_pain_payment_terms ?? '',
    retailer_supplier_pain_support: row.retailer_supplier_pain_support ?? '',
    retailer_supplier_pain_other: row.retailer_supplier_pain_other ?? '',
    section_a: asSectionPayload(row.section_a),
    section_b: asSectionPayload(row.section_b),
    section_c: asSectionPayload(row.section_c),
    section_d: asSectionPayload(row.section_d),
    section_e: asSectionPayload(row.section_e),
    section_f: asSectionPayload(row.section_f),
  })
  const guide = sectionsForVisit(row.visit_type, pc)
  for (const s of guide) {
    const k = sectionKey(s.letter)
    const existing = base[k]
    for (const f of s.fields) {
      if (!(f.key in existing)) existing[f.key] = ''
    }
  }
  return base
}

function formStateToInsert(state: FieldVisitFormState, createdBy: string | null) {
  const marginPct = state.retailer_margin_expectation_pct.trim()
  const pc = normalizeProductCategory(state.product_category)
  return {
    visit_type: state.visit_type,
    product_category: pc,
    visited_at: state.visited_at,
    location: state.location.trim() || null,
    customer_id: state.customer_id.trim() || null,
    participant_label: state.participant_label.trim() || null,
    competitor_brand: state.competitor_brand.trim() || null,
    competitor_product: state.competitor_product.trim() || null,
    section_a: state.section_a,
    section_b: state.section_b,
    section_c: state.section_c,
    section_d: state.section_d,
    section_e: state.section_e,
    section_f: state.section_f,
    retailer_margin_expectation_pct:
      state.visit_type === 'retailer' && marginPct ? Number(marginPct) : null,
    retailer_margin_expectation_notes:
      state.visit_type === 'retailer' ? state.retailer_margin_expectation_notes.trim() || null : null,
    retailer_preferred_price_range:
      state.visit_type === 'retailer' ? state.retailer_preferred_price_range.trim() || null : null,
    retailer_commercial_terms_notes:
      state.visit_type === 'retailer' ? state.retailer_commercial_terms_notes.trim() || null : null,
    retailer_supplier_pain_delivery:
      state.visit_type === 'retailer' ? state.retailer_supplier_pain_delivery.trim() || null : null,
    retailer_supplier_pain_stockouts:
      state.visit_type === 'retailer' ? state.retailer_supplier_pain_stockouts.trim() || null : null,
    retailer_supplier_pain_payment_terms:
      state.visit_type === 'retailer' ? state.retailer_supplier_pain_payment_terms.trim() || null : null,
    retailer_supplier_pain_support:
      state.visit_type === 'retailer' ? state.retailer_supplier_pain_support.trim() || null : null,
    retailer_supplier_pain_other:
      state.visit_type === 'retailer' ? state.retailer_supplier_pain_other.trim() || null : null,
    strongest_quote: state.strongest_quote.trim() || null,
    interviewer_takeaway: state.interviewer_takeaway.trim() || null,
    created_by: createdBy,
  }
}

export function useFieldVisit(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.hife.fieldVisit(id ?? ''),
    enabled: !!id,
    queryFn: async (): Promise<FieldVisitRow> => {
      const { data, error } = await supabase.from('crm_field_visits').select('*').eq('id', id!).single()
      if (error) throw error
      return data as FieldVisitRow
    },
  })
}

export function useFieldVisits(filters?: { type?: FieldVisitType; customerId?: string }) {
  return useQuery({
    queryKey: queryKeys.hife.fieldVisits(filters),
    queryFn: async (): Promise<FieldVisitRow[]> => {
      let q = supabase
        .from('crm_field_visits')
        .select('*')
        .order('visited_at', { ascending: false })
        .limit(100)
      if (filters?.type) q = q.eq('visit_type', filters.type)
      if (filters?.customerId) q = q.eq('customer_id', filters.customerId)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as FieldVisitRow[]
    },
  })
}

export function useSaveFieldVisit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (opts: { id?: string; state: FieldVisitFormState; userId: string | null }) => {
      const payload = formStateToInsert(opts.state, opts.userId)
      if (opts.id) {
        const { data, error } = await supabase
          .from('crm_field_visits')
          .update(payload)
          .eq('id', opts.id)
          .select('id')
          .single()
        if (error) throw error
        return data.id as string
      }
      const { data, error } = await supabase
        .from('crm_field_visits')
        .insert(payload)
        .select('id')
        .single()
      if (error) throw error
      return data.id as string
    },
    onSuccess: (id, vars) => {
      qc.invalidateQueries({ queryKey: queryKeys.hife.fieldVisits() })
      qc.invalidateQueries({ queryKey: queryKeys.hife.fieldVisit(id) })
      if (vars.state.customer_id) {
        qc.invalidateQueries({ queryKey: queryKeys.hife.clinic(vars.state.customer_id, true) })
        qc.invalidateQueries({ queryKey: queryKeys.hife.clinic(vars.state.customer_id, false) })
        qc.invalidateQueries({ queryKey: queryKeys.hife.pharmacy(vars.state.customer_id, true, true) })
        qc.invalidateQueries({ queryKey: queryKeys.hife.pharmacy(vars.state.customer_id, false, false) })
      }
    },
  })
}
