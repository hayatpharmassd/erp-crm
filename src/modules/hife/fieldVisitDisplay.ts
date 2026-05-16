import type { Json } from '../../types/database'
import type { FieldVisitRow } from './useFieldVisit'
import type { ProductCategory } from './fieldVisitTypes'
import { normalizeProductCategory } from './useFieldVisit'

export interface RetailerIntelSummary {
  productCategory: ProductCategory | null
  marginPct: number | null
  marginNotes: string | null
  priceRange: string | null
  commercialTerms: string | null
  supplierPain: {
    delivery: string | null
    stockouts: string | null
    paymentTerms: string | null
    support: string | null
    other: string | null
  }
  takeaway: string | null
  visitedAt: string | null
}

/** Latest retailer visit row or penetration_checklist.field_visit_retailer snapshot. */
export function retailerIntelFromVisit(row: FieldVisitRow | undefined): RetailerIntelSummary | null {
  if (!row || row.visit_type !== 'retailer') return null
  return {
    productCategory:
      row.product_category != null ? normalizeProductCategory(row.product_category) : null,
    marginPct: row.retailer_margin_expectation_pct,
    marginNotes: row.retailer_margin_expectation_notes,
    priceRange: row.retailer_preferred_price_range,
    commercialTerms: row.retailer_commercial_terms_notes,
    supplierPain: {
      delivery: row.retailer_supplier_pain_delivery,
      stockouts: row.retailer_supplier_pain_stockouts,
      paymentTerms: row.retailer_supplier_pain_payment_terms,
      support: row.retailer_supplier_pain_support,
      other: row.retailer_supplier_pain_other,
    },
    takeaway: row.interviewer_takeaway,
    visitedAt: row.visited_at,
  }
}

export function retailerIntelFromChecklist(checklist: Json | null | undefined): RetailerIntelSummary | null {
  if (!checklist || typeof checklist !== 'object' || Array.isArray(checklist)) return null
  const snap = (checklist as Record<string, unknown>).field_visit_retailer
  if (!snap || typeof snap !== 'object' || Array.isArray(snap)) return null
  const o = snap as Record<string, unknown>
  const pain = o.supplier_pain
  const painObj =
    pain && typeof pain === 'object' && !Array.isArray(pain) ? (pain as Record<string, unknown>) : {}
  return {
    productCategory:
      typeof o.product_category === 'string' ? normalizeProductCategory(o.product_category) : null,
    marginPct: typeof o.margin_expectation_pct === 'number' ? o.margin_expectation_pct : null,
    marginNotes: (o.margin_expectation_notes as string) ?? null,
    priceRange: (o.preferred_price_range as string) ?? null,
    commercialTerms: (o.commercial_terms_notes as string) ?? null,
    supplierPain: {
      delivery: (painObj.delivery as string) ?? null,
      stockouts: (painObj.stockouts as string) ?? null,
      paymentTerms: (painObj.payment_terms as string) ?? null,
      support: (painObj.support as string) ?? null,
      other: (painObj.other as string) ?? null,
    },
    takeaway: (o.interviewer_takeaway as string) ?? null,
    visitedAt: (o.visited_at as string) ?? null,
  }
}
