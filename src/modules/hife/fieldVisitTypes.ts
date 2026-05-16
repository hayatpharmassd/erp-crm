/**
 * Universal market-research field visit template (HIFE_Market_Research logic, category-agnostic).
 * Reps pick Product category first; section A–F merges base + category pivot questions.
 */

export type FieldVisitType = 'customer' | 'retailer' | 'distributor' | 'competitor'

export type ProductCategory =
  | 'pharmaceuticals'
  | 'nutraceuticals'
  | 'cosmetics_skincare'
  | 'general_health'

export const FIELD_VISIT_TYPE_LABELS: Record<FieldVisitType, string> = {
  customer: 'Customer / end-user',
  retailer: 'Retailer (pharmacy, beauty, supermarket, etc.)',
  distributor: 'Distributor (wholesaler / regional)',
  competitor: 'Competitor field observation',
}

export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  pharmaceuticals: 'Pharmaceuticals (Rx / OTC)',
  nutraceuticals: 'Nutraceuticals (supplements / vitamins)',
  cosmetics_skincare: 'Cosmetics & skincare',
  general_health: 'General health products',
}

export const PRODUCT_CATEGORIES_ORDER: ProductCategory[] = [
  'pharmaceuticals',
  'nutraceuticals',
  'cosmetics_skincare',
  'general_health',
]

export const SECTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const
export type SectionLetter = (typeof SECTION_LETTERS)[number]

export interface FieldVisitMeta {
  product_category: ProductCategory
  visited_at: string
  location: string
  customer_id: string
  participant_label: string
  competitor_brand: string
  competitor_product: string
  strongest_quote: string
  interviewer_takeaway: string
}

export interface RetailerCommercialFields {
  retailer_margin_expectation_pct: string
  retailer_margin_expectation_notes: string
  retailer_preferred_price_range: string
  retailer_commercial_terms_notes: string
}

export interface RetailerSupplierPainFields {
  retailer_supplier_pain_delivery: string
  retailer_supplier_pain_stockouts: string
  retailer_supplier_pain_payment_terms: string
  retailer_supplier_pain_support: string
  retailer_supplier_pain_other: string
}

export type SectionPayload = Record<string, string>

export interface FieldVisitFormState extends FieldVisitMeta, RetailerCommercialFields, RetailerSupplierPainFields {
  visit_type: FieldVisitType
  section_a: SectionPayload
  section_b: SectionPayload
  section_c: SectionPayload
  section_d: SectionPayload
  section_e: SectionPayload
  section_f: SectionPayload
}

export interface SectionFieldDef {
  key: string
  label: string
  placeholder?: string
  multiline?: boolean
}

export interface SectionGuide {
  letter: SectionLetter
  title: string
  objective: string
  fields: SectionFieldDef[]
}

const ta = (fields: SectionFieldDef[]): SectionFieldDef[] => fields

/** Base guides — wording is inventory-agnostic (product / category). */
const BASE_CUSTOMER: SectionGuide[] = [
  {
    letter: 'A',
    title: 'Warm-up and background',
    objective: 'Participant profile — age, occupation, location, lifestyle, spending context.',
    fields: ta([
      { key: 'age_range', label: 'Age range' },
      { key: 'occupation', label: 'Occupation' },
      { key: 'location', label: 'Location' },
      { key: 'lifestyle', label: 'Lifestyle', multiline: true },
      { key: 'income_context', label: 'Income / shopping context', multiline: true },
      { key: 'notes', label: 'Additional notes', multiline: true },
    ]),
  },
  {
    letter: 'B',
    title: 'Usage routine and habits',
    objective: 'How they use products in this category — frequency, mix, motivations, spend.',
    fields: ta([
      { key: 'routine_summary', label: 'Typical usage routine for this category', multiline: true },
      { key: 'frequency', label: 'How often products are used' },
      { key: 'main_categories', label: 'Sub-categories / formats relied on most', multiline: true },
      { key: 'needs_addressed', label: 'Problems or needs addressed', multiline: true },
      { key: 'products_per_period', label: 'Products used per day or week (approx.)' },
      { key: 'monthly_spend', label: 'Monthly spend in this category (approx.)' },
      { key: 'recent_purchase', label: 'Recent purchase — what triggered it', multiline: true },
    ]),
  },
  {
    letter: 'C',
    title: 'Current brands and loyalty',
    objective: 'Brands used, loyalty drivers, frustrations, switching conditions.',
    fields: ta([
      { key: 'brands_used', label: 'Current brands / SKUs used', multiline: true },
      { key: 'choice_drivers', label: 'What influenced those choices', multiline: true },
      { key: 'satisfaction', label: 'Satisfaction & frustrations', multiline: true },
      { key: 'switch_triggers', label: 'What would make them switch', multiline: true },
    ]),
  },
  {
    letter: 'D',
    title: 'Buying journey and decision drivers',
    objective: 'Where they buy, who influences, practicality (size, price, packaging).',
    fields: ta([
      { key: 'purchase_channels', label: 'Where they usually buy', multiline: true },
      { key: 'decision_influencers', label: 'Strongest influence on final decision', multiline: true },
      { key: 'hesitations', label: 'What makes them hesitate', multiline: true },
      { key: 'price_worth', label: 'How they judge value for money', multiline: true },
      { key: 'size_price_packaging', label: 'Size, price band, packaging preferences', multiline: true },
    ]),
  },
  {
    letter: 'E',
    title: 'What matters in the product',
    objective: 'Attributes that win or kill the sale — quality signals, reputation, labeling.',
    fields: ta([
      { key: 'priority_features', label: 'Features or attributes they look for', multiline: true },
      { key: 'non_negotiable', label: 'Non-negotiable attributes' },
      { key: 'first_notice', label: 'What they notice first (shelf / online)', multiline: true },
      { key: 'priority_shifts', label: 'Recent changes in priorities', multiline: true },
    ]),
  },
  {
    letter: 'F',
    title: 'Reactions to a new brand or SKU',
    objective: 'Openness, trust, concerns, willingness to recommend.',
    fields: ta([
      { key: 'openness', label: 'Openness to trying something new', multiline: true },
      { key: 'trust_builders', label: 'What would build trust quickly', multiline: true },
      { key: 'concerns', label: 'Concerns before trying', multiline: true },
      { key: 'referral_triggers', label: 'What would make them recommend', multiline: true },
    ]),
  },
]

const BASE_RETAILER: SectionGuide[] = [
  {
    letter: 'A',
    title: 'Store background',
    objective: 'Store type, traffic, role of this product category.',
    fields: ta([
      { key: 'store_type', label: 'Store type' },
      { key: 'location_detail', label: 'Location / catchment' },
      { key: 'customer_traffic', label: 'Customer flow / traffic', multiline: true },
      { key: 'category_importance', label: 'Importance of this category vs others', multiline: true },
      { key: 'busy_periods', label: 'Busiest periods for this category', multiline: true },
    ]),
  },
  {
    letter: 'B',
    title: 'What is selling now',
    objective: 'Leaders, movement, complaints, assortment gaps.',
    fields: ta([
      { key: 'best_selling_brands', label: 'Best-selling brands / SKUs', multiline: true },
      { key: 'volumes_patterns', label: 'Volumes & velocity patterns', multiline: true },
      { key: 'customer_requests', label: 'Customer requests (unmet)', multiline: true },
      { key: 'complaints_gaps', label: 'Complaints & shelf gaps', multiline: true },
      { key: 'demographic_patterns', label: 'Patterns by segment (age, gender, etc.)', multiline: true },
    ]),
  },
  {
    letter: 'C',
    title: 'Pricing and commercial expectations',
    objective: 'Margins, bands, promotions — structured margin fields render below.',
    fields: ta([
      { key: 'discount_preferences', label: 'Views on discounts & promotions', multiline: true },
      { key: 'commercial_attractiveness', label: 'What makes a SKU worth shelf space', multiline: true },
    ]),
  },
  {
    letter: 'D',
    title: 'Supplier experience',
    objective: 'Partners, reliability — structured pain-point fields render below.',
    fields: ta([
      { key: 'current_suppliers', label: 'Suppliers / principals they work with', multiline: true },
      { key: 'successful_relationships', label: 'Examples of strong partnerships', multiline: true },
      { key: 'reliability_signals', label: 'Reliable vs difficult partner signals', multiline: true },
    ]),
  },
  {
    letter: 'E',
    title: 'Market gaps and opportunities',
    objective: 'Unmet demand and trends.',
    fields: ta([
      { key: 'underserved_needs', label: 'Most underserved customer need', multiline: true },
      { key: 'new_product_ideas', label: 'New launches that could perform here', multiline: true },
      { key: 'trends', label: 'Category trends — next 6–12 months', multiline: true },
    ]),
  },
  {
    letter: 'F',
    title: 'Openness to new brands',
    objective: 'Listing appetite, launch support, reorder logic.',
    fields: ta([
      { key: 'willingness', label: 'Would they list / promote a new line?', multiline: true },
      { key: 'launch_support', label: 'Support that reduces trial risk', multiline: true },
      { key: 'risk_reducers', label: 'What reduces listing risk', multiline: true },
      { key: 'reorder_criteria', label: 'Reorder decision after pilot', multiline: true },
    ]),
  },
]

const BASE_DISTRIBUTOR: SectionGuide[] = [
  {
    letter: 'A',
    title: 'Business background',
    objective: 'Scale, geography, relevance to this category.',
    fields: ta([
      { key: 'years_operating', label: 'Years operating' },
      { key: 'regions_covered', label: 'Regions covered', multiline: true },
      { key: 'sales_team_size', label: 'Sales team size' },
      { key: 'categories_handled', label: 'Categories in portfolio today', multiline: true },
      { key: 'brand_fit', label: 'What makes a supplier a good fit', multiline: true },
    ]),
  },
  {
    letter: 'B',
    title: 'Current portfolio performance',
    objective: 'Winners, laggards, operational friction.',
    fields: ta([
      { key: 'portfolio_brands', label: 'Key brands / SKUs distributed in this category', multiline: true },
      { key: 'performance_patterns', label: 'Why some lines outperform others', multiline: true },
      { key: 'obstacles', label: 'Biggest obstacles to moving inventory', multiline: true },
      { key: 'slow_movers', label: 'Slow movers — causes', multiline: true },
    ]),
  },
  {
    letter: 'C',
    title: 'Commercial requirements',
    objective: 'Terms that gate a yes — margins, credit, MOQ, returns, dating.',
    fields: ta([
      { key: 'margin_terms', label: 'Margin expectations', multiline: true },
      { key: 'credit_terms', label: 'Credit terms' },
      { key: 'moq_returns', label: 'MOQ, returns, shelf-life expectations', multiline: true },
      { key: 'negotiation_pain', label: 'Hardest negotiation points', multiline: true },
      { key: 'supplier_mistakes', label: 'Common mistakes new principals make', multiline: true },
    ]),
  },
  {
    letter: 'D',
    title: 'Logistics and delivery readiness',
    objective: 'Capacity, replenishment, special handling.',
    fields: ta([
      { key: 'warehouse_capacity', label: 'Warehouse / capacity notes', multiline: true },
      { key: 'delivery_capability', label: 'Delivery capability & cadence', multiline: true },
      { key: 'stock_systems', label: 'Visibility & replenishment process', multiline: true },
      { key: 'scale_limits', label: 'Limits to scaling fast', multiline: true },
      { key: 'launch_ops_support', label: 'Ops support needed at launch', multiline: true },
    ]),
  },
  {
    letter: 'E',
    title: 'Market view',
    objective: 'Share, price ladders, geography, whitespace.',
    fields: ta([
      { key: 'dominant_brands', label: 'Dominant players today', multiline: true },
      { key: 'price_points', label: 'Fastest-moving price points', multiline: true },
      { key: 'regional_opportunity', label: 'Strong / underserved regions', multiline: true },
      { key: 'market_gap', label: 'Clearest gap for a new entrant', multiline: true },
    ]),
  },
  {
    letter: 'F',
    title: 'Conditions for taking a new principal',
    objective: 'Commitment hurdles, trade spend, KPIs.',
    fields: ta([
      { key: 'commitment_conditions', label: 'Conditions to onboard a new line', multiline: true },
      { key: 'marketing_investment', label: 'Expected marketing / promo investment', multiline: true },
      { key: 'training_materials', label: 'Training & POS expectations', multiline: true },
      { key: 'success_metrics', label: 'How they judge success', multiline: true },
    ]),
  },
]

const BASE_COMPETITOR: SectionGuide[] = [
  {
    letter: 'A',
    title: 'Core product details',
    objective: 'Identity, positioning, factual claims.',
    fields: ta([
      { key: 'category', label: 'Category / segment' },
      { key: 'size', label: 'Pack size / strength / variant' },
      { key: 'composition_claims', label: 'Composition, actives, or claims on pack', multiline: true },
      { key: 'market_description', label: 'How staff describe benefits', multiline: true },
    ]),
  },
  {
    letter: 'B',
    title: 'Pricing and offers',
    objective: 'Price ladder, mechanics, elasticity signals.',
    fields: ta([
      { key: 'retail_price', label: 'Retail price observed' },
      { key: 'wholesale_price', label: 'Wholesale price (if known)' },
      { key: 'promotions', label: 'Promotions / bundles', multiline: true },
      { key: 'pricing_position', label: 'Value vs premium read', multiline: true },
    ]),
  },
  {
    letter: 'C',
    title: 'Packaging and positioning',
    objective: 'Shelf story, clarity, credibility.',
    fields: ta([
      { key: 'packaging_notes', label: 'Pack quality & standout cues', multiline: true },
      { key: 'target_audience', label: 'Target buyer signal', multiline: true },
      { key: 'trust_signals', label: 'Trust vs doubt triggers', multiline: true },
    ]),
  },
  {
    letter: 'D',
    title: 'Distribution and visibility',
    objective: 'Width of distribution, shelf real estate.',
    fields: ta([
      { key: 'distribution', label: 'Distribution width', multiline: true },
      { key: 'shelf_placement', label: 'Placement & visibility', multiline: true },
      { key: 'stock_consistency', label: 'Stock reliability / OOS pattern', multiline: true },
    ]),
  },
  {
    letter: 'E',
    title: 'Marketing and activation',
    objective: 'In-store and outbound support.',
    fields: ta([
      { key: 'in_store_marketing', label: 'In-store activation', multiline: true },
      { key: 'external_marketing', label: 'Digital / broadcast / influencer', multiline: true },
      { key: 'consistency', label: 'Always-on vs campaign spikes', multiline: true },
    ]),
  },
  {
    letter: 'F',
    title: 'Strengths, weaknesses, openings',
    objective: 'Competitive takeaway for planning.',
    fields: ta([
      { key: 'strengths', label: 'Biggest observed strength', multiline: true },
      { key: 'weaknesses', label: 'Vulnerabilities', multiline: true },
      { key: 'opportunity', label: 'Opening for challenger', multiline: true },
    ]),
  },
]

function baseSectionsForVisitType(type: FieldVisitType): SectionGuide[] {
  switch (type) {
    case 'customer':
      return BASE_CUSTOMER
    case 'retailer':
      return BASE_RETAILER
    case 'distributor':
      return BASE_DISTRIBUTOR
    case 'competitor':
      return BASE_COMPETITOR
  }
}

/** Extra fields keyed by SectionLetter — prefixed keys avoid collisions with base templates. */
type CategoryAdditions = Partial<Record<SectionLetter, SectionFieldDef[]>>

/** Per category + visit-type pivot questions */
const CATEGORY_SECTION_ADDITIONS: Record<
  ProductCategory,
  Partial<Record<FieldVisitType, CategoryAdditions>>
> = {
  pharmaceuticals: {
    customer: {
      B: ta([
        {
          key: 'pivot_rx_otc_behavior',
          label: 'Rx vs OTC behaviour in this household',
          multiline: true,
        },
      ]),
      D: ta([
        {
          key: 'pivot_prescriber_influence',
          label: 'Prescriber / HCP influence on choice (who prescribes or advises)',
          multiline: true,
        },
        {
          key: 'pivot_pharmacist_counter',
          label: 'Role of pharmacist or counter counselling',
          multiline: true,
        },
      ]),
      E: ta([
        {
          key: 'pivot_regulatory_status',
          label: 'Registration, pharmacy-only rules, pedigree — signals that matter',
          multiline: true,
        },
        {
          key: 'pivot_compliance_proof',
          label: 'Evidence of authenticity / cold chain / batch trust (what they check)',
          multiline: true,
        },
      ]),
    },
    retailer: {
      A: ta([
        { key: 'pivot_dispensing_facilities', label: 'Rx counter, consultation, OTC zone layout', multiline: true },
      ]),
      B: ta([
        {
          key: 'pivot_prescriber_demand',
          label: 'SKU demand tied to prescribing / tenders / formulary chatter',
          multiline: true,
        },
      ]),
      D: ta([
        {
          key: 'pivot_regulator_supplier_issues',
          label: 'Supplier pain tied to dossiers, batch releases, narcotics controls, recalls',
          multiline: true,
        },
      ]),
    },
    distributor: {
      B: ta([
        { key: 'pivot_controlled_supply', label: 'Controlled / cold-chain SKU notes', multiline: true },
      ]),
      C: ta([
        {
          key: 'pivot_regulatory_trade_terms',
          label: 'Regulatory paperwork, quotas, tenders — commercial impact',
          multiline: true,
        },
      ]),
      D: ta([
        { key: 'pivot_quality_gdp', label: 'GDP / QA expectations for principals', multiline: true },
      ]),
    },
    competitor: {
      A: ta([
        {
          key: 'pivot_rx_otc_labelling',
          label: 'Rx vs OTC markings, leaflet, DIN/registration visible',
          multiline: true,
        },
      ]),
      C: ta([
        { key: 'pivot_reg_labelling_quality', label: 'Regulatory copy clarity & prominence', multiline: true },
      ]),
      E: ta([
        { key: 'pivot_hcp_messaging', label: 'Medical / pharmacist-facing materials spotted', multiline: true },
      ]),
    },
  },
  nutraceuticals: {
    customer: {
      B: ta([
        {
          key: 'pivot_lifestyle_context',
          label: 'Lifestyle routines this product sits in (sport, wellness, aging, diet)',
          multiline: true,
        },
      ]),
      E: ta([
        {
          key: 'pivot_benefit_claims',
          label: 'Benefit claims that attract vs those they mistrust',
          multiline: true,
        },
        {
          key: 'pivot_dosing_format',
          label: 'Formats they prefer (softgel, powder, liquid) and why',
          multiline: true,
        },
      ]),
      F: ta([
        {
          key: 'pivot_evidence_vs_story',
          label: 'Studies, icons, influencer story — what tips purchase',
          multiline: true,
        },
      ]),
    },
    retailer: {
      B: ta([
        { key: 'pivot_trend_skus', label: 'Trending supplement ingredients or stacks', multiline: true },
      ]),
      E: ta([
        { key: 'pivot_claim_risk', label: 'Shelf claim compliance concerns / gray-area stories', multiline: true },
      ]),
    },
    distributor: {
      B: ta([
        { key: 'pivot_wellness_velocity', label: 'Wellness SKU velocity notes', multiline: true },
      ]),
      C: ta([
        { key: 'pivot_claim_docs', label: 'Proof-of-claim dossiers principals must provide', multiline: true },
      ]),
    },
    competitor: {
      A: ta([
        { key: 'pivot_facts_panel', label: 'Facts panel highlights (strengths, certs, allergens)', multiline: true },
      ]),
      E: ta([
        { key: 'pivot_claim_messaging', label: 'Marketing claims on pack / shopper comms', multiline: true },
      ]),
    },
  },
  cosmetics_skincare: {
    customer: {
      B: ta([
        { key: 'pivot_routine_slots', label: 'AM/PM routines or layering for this category', multiline: true },
      ]),
      E: ta([
        { key: 'pivot_texture_fragrance_inci', label: 'Texture, scent, ingredient callouts noticed', multiline: true },
      ]),
    },
    retailer: {
      B: ta([
        { key: 'pivot_tester_experience', label: 'Trial / tester dynamics driving conversion', multiline: true },
      ]),
    },
    distributor: {
      B: ta([
        { key: 'pivot_seasonality', label: 'Seasonality, gifting, regimen bundles', multiline: true },
      ]),
    },
    competitor: {
      A: ta([
        { key: 'pivot_claim_beauty', label: 'Cosmetic/beauty claims & hero ingredient story', multiline: true },
      ]),
      C: ta([
        { key: 'pivot_visual_positioning', label: 'Shelf aesthetics vs clinical cues', multiline: true },
      ]),
    },
  },
  general_health: {
    customer: {
      B: ta([
        { key: 'pivot_everyday_need', label: 'Everyday need this category solves', multiline: true },
      ]),
      E: ta([
        { key: 'pivot_tradeoffs', label: 'Quality vs convenience vs price trade-offs', multiline: true },
      ]),
    },
    retailer: {
      E: ta([
        { key: 'pivot_bulk_value', label: 'Family-pack / twin-pack / promo mechanics that move volume', multiline: true },
      ]),
    },
    distributor: {
      E: ta([
        { key: 'pivot_mass_reach', label: 'Mass-market reach vs speciality split', multiline: true },
      ]),
    },
    competitor: {
      F: ta([
        { key: 'pivot_substitution', label: 'Private label or adjacent category substitution risk', multiline: true },
      ]),
    },
  },
}

function mergeSections(base: SectionGuide[], additions: CategoryAdditions): SectionGuide[] {
  const add = additions ?? {}
  return base.map((s) => {
    const extra = add[s.letter]
    if (!extra?.length) return s
    return { ...s, fields: [...s.fields, ...extra] }
  })
}

/** Full section definition for rendering + payloads (depends on category). */
export function sectionsForVisit(type: FieldVisitType, category: ProductCategory): SectionGuide[] {
  const base = baseSectionsForVisitType(type)
  const adds = CATEGORY_SECTION_ADDITIONS[category]?.[type] ?? {}
  return mergeSections(base, adds as CategoryAdditions)
}

export function emptySectionPayloadForVisit(
  type: FieldVisitType,
  category: ProductCategory,
): Record<SectionLetter, SectionPayload> {
  const guide = sectionsForVisit(type, category)
  const out = {} as Record<SectionLetter, SectionPayload>
  for (const s of guide) {
    const payload: SectionPayload = {}
    for (const f of s.fields) payload[f.key] = ''
    out[s.letter] = payload
  }
  return out
}

/** Alias for callers that only vary visit type visually — always pass category explicitly in forms. */
export function sectionsForType(type: FieldVisitType): SectionGuide[] {
  return sectionsForVisit(type, 'general_health')
}

export function mergePayloadsAfterCategoryChange(
  state: FieldVisitFormState,
  nextCategory: ProductCategory,
): FieldVisitFormState {
  const guide = sectionsForVisit(state.visit_type, nextCategory)
  const next: FieldVisitFormState = {
    ...state,
    product_category: nextCategory,
    section_a: { ...state.section_a },
    section_b: { ...state.section_b },
    section_c: { ...state.section_c },
    section_d: { ...state.section_d },
    section_e: { ...state.section_e },
    section_f: { ...state.section_f },
  }
  const byLetter: Record<SectionLetter, SectionPayload> = {
    A: next.section_a,
    B: next.section_b,
    C: next.section_c,
    D: next.section_d,
    E: next.section_e,
    F: next.section_f,
  }
  for (const s of guide) {
    const cur = byLetter[s.letter]
    for (const f of s.fields) {
      if (!(f.key in cur)) cur[f.key] = ''
    }
  }
  return next
}

export function defaultFieldVisitFormState(
  type: FieldVisitType,
  partial?: Partial<FieldVisitFormState>,
): FieldVisitFormState {
  const category = partial?.product_category ?? 'general_health'
  const sections = emptySectionPayloadForVisit(type, category)
  return {
    visit_type: type,
    product_category: category,
    visited_at: new Date().toISOString().slice(0, 10),
    location: '',
    customer_id: '',
    participant_label: '',
    competitor_brand: '',
    competitor_product: '',
    strongest_quote: '',
    interviewer_takeaway: '',
    retailer_margin_expectation_pct: '',
    retailer_margin_expectation_notes: '',
    retailer_preferred_price_range: '',
    retailer_commercial_terms_notes: '',
    retailer_supplier_pain_delivery: '',
    retailer_supplier_pain_stockouts: '',
    retailer_supplier_pain_payment_terms: '',
    retailer_supplier_pain_support: '',
    retailer_supplier_pain_other: '',
    section_a: sections.A,
    section_b: sections.B,
    section_c: sections.C,
    section_d: sections.D,
    section_e: sections.E,
    section_f: sections.F,
    ...partial,
  }
}

export function sectionKey(letter: SectionLetter): keyof Pick<
  FieldVisitFormState,
  'section_a' | 'section_b' | 'section_c' | 'section_d' | 'section_e' | 'section_f'
> {
  const map = {
    A: 'section_a',
    B: 'section_b',
    C: 'section_c',
    D: 'section_d',
    E: 'section_e',
    F: 'section_f',
  } as const
  return map[letter]
}

export function pivotSummary(category: ProductCategory): string {
  const m: Record<ProductCategory, string> = {
    pharmaceuticals: 'Extra focus: prescriber/pharmacist influence and regulatory authenticity.',
    nutraceuticals: 'Extra focus: lifestyle context and supplement benefit claims.',
    cosmetics_skincare: 'Extra focus: routine placement, sensory & ingredient cues.',
    general_health: 'Balanced prompts for broader health & household categories.',
  }
  return m[category]
}
