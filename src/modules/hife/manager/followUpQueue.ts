import type { Json } from '@/types/database'
import { jubaTodayISO } from '@/modules/hife/dailyFlow/jubaDate'

export type CollectionPaymentStatus = 'current' | 'due_soon' | 'overdue' | 'unknown' | 'na'

export type OrderActivationPayload = {
  order_taken: boolean | null
  order_value: string | null
  staff_trained: boolean | null
  mini_activation: boolean | null
  promised_fulfillment_date: string | null
  order_delayed: boolean | null
  delay_notes: string | null
}

export type PharmacySummaryWithCollections = {
  stock_issues?: unknown
  expiry_risks?: unknown
  competitor_activity?: Record<string, unknown>
  order_taken?: boolean | null
  staff_trained?: boolean | null
  mini_activation?: boolean | null
  collection_payment_status?: CollectionPaymentStatus
}

export type ManagerQueueCategory =
  | 'delayed_order'
  | 'payment_collection'
  | 'competitor_threat'
  | 'pharmacy_overdue_priority'
  | 'governance_fleet_insurance'
  | 'governance_fleet_sticker'
  | 'governance_fleet_fire_extinguisher'
  | 'governance_contract'
  | 'governance_service_due'

export type ManagerQueueItem = {
  key: string
  category: ManagerQueueCategory
  priority: number
  title: string
  detail: string
  source: 'visit' | 'receivable' | 'rep_flag' | 'governance'
  occurred_at: string
  facility_name?: string
  pharmacy_name?: string
  rep_name?: string
  href?: string
  /** rep_flag only */
  follow_up_id?: string
}

function asOrderActivation(raw: Json | null): Partial<OrderActivationPayload> {
  if (!raw || typeof raw !== 'object') return {}
  return raw as Partial<OrderActivationPayload>
}

function asSummary(raw: Json | null): PharmacySummaryWithCollections {
  if (!raw || typeof raw !== 'object') return {}
  return raw as PharmacySummaryWithCollections
}

function parseStockLineProductIds(stock_audit: Json | null): Map<string, boolean> {
  const m = new Map<string, boolean>()
  if (!Array.isArray(stock_audit)) return m
  for (const row of stock_audit) {
    if (row && typeof row === 'object' && 'product_id' in row) {
      const pid = (row as { product_id?: string; in_stock?: boolean }).product_id
      if (pid) m.set(pid, (row as { in_stock?: boolean }).in_stock === true)
    }
  }
  return m
}

export type VisitRowForQueue = {
  id: string
  submitted_at: string
  facility_id: string
  pharmacy_customer_id: string
  profile_id: string
  order_activation: Json | null
  summary_snapshot: Json | null
  facility?: { name: string } | null
  pharmacy?: { name: string } | null
  rep?: { full_name: string | null } | null
}

export type FollowUpRow = {
  id: string
  created_at: string
  kind: string
  title: string
  detail: string
  facility_id: string
  pharmacy_customer_id: string | null
  profile_id: string
  facility?: { name: string } | null
  pharmacy?: { name: string | null } | null
  rep?: { full_name: string | null } | null
}

export type ReceivableRow = {
  id: string
  customer_name: string
  outstanding_usd: number
  status: string
  due_date: string | null
  description: string | null
}

export function buildManagerFollowUpQueue(params: {
  visits: VisitRowForQueue[]
  repFlags: FollowUpRow[]
  receivables: ReceivableRow[]
  pharmacyNameById: Map<string, string>
  jubaToday?: string
  governanceItems?: ManagerQueueItem[]
}): ManagerQueueItem[] {
  const today = params.jubaToday ?? jubaTodayISO()
  const items: ManagerQueueItem[] = []

  for (const v of params.visits) {
    const oa = asOrderActivation(v.order_activation)
    const sum = asSummary(v.summary_snapshot)
    const fac = v.facility?.name ?? 'Facility'
    const pharm = v.pharmacy?.name ?? params.pharmacyNameById.get(v.pharmacy_customer_id) ?? 'Pharmacy'
    const rep = v.rep?.full_name?.trim() || 'Rep'

    if (sum.collection_payment_status === 'overdue') {
      items.push({
        key: `pay-${v.id}`,
        category: 'pharmacy_overdue_priority',
        priority: 0,
        title: `Overdue payment signal · ${pharm}`,
        detail: `${fac} · Visit ${new Date(v.submitted_at).toLocaleDateString()} · Rep: ${rep}. Follow up on collections.`,
        source: 'visit',
        occurred_at: v.submitted_at,
        facility_name: fac,
        pharmacy_name: pharm,
        rep_name: rep,
        href: `/crm/smart-visits/pharmacy`,
      })
    }

    if (oa.order_taken === true) {
      if (oa.order_delayed === true) {
        items.push({
          key: `delay-flag-${v.id}`,
          category: 'delayed_order',
          priority: 1,
          title: `Delayed order flagged · ${pharm}`,
          detail: [oa.delay_notes?.trim(), oa.promised_fulfillment_date ? `Promised: ${oa.promised_fulfillment_date}` : null]
            .filter(Boolean)
            .join(' · ') || 'Rep flagged fulfillment delay on last pharmacy visit.',
          source: 'visit',
          occurred_at: v.submitted_at,
          facility_name: fac,
          pharmacy_name: pharm,
          rep_name: rep,
        })
      } else if (oa.promised_fulfillment_date && oa.promised_fulfillment_date < today) {
        items.push({
          key: `delay-date-${v.id}`,
          category: 'delayed_order',
          priority: 2,
          title: `Promised fulfillment passed · ${pharm}`,
          detail: `Promised date ${oa.promised_fulfillment_date} is before today (${today}).`,
          source: 'visit',
          occurred_at: v.submitted_at,
          facility_name: fac,
          pharmacy_name: pharm,
          rep_name: rep,
        })
      }
    }
  }

  for (const r of params.receivables) {
    if (r.status !== 'overdue' || r.outstanding_usd <= 0) continue
    items.push({
      key: `recv-${r.id}`,
      category: 'payment_collection',
      priority: 1,
      title: `Receivable overdue · ${r.customer_name}`,
      detail: `Outstanding USD ${r.outstanding_usd.toFixed(2)}${r.due_date ? ` · Due ${r.due_date}` : ''}${r.description ? ` · ${r.description}` : ''}`,
      source: 'receivable',
      occurred_at: r.due_date ?? new Date().toISOString(),
      href: `/receivables`,
    })
  }

  for (const f of params.repFlags) {
    const cat =
      f.kind === 'competitor_threat'
        ? 'competitor_threat'
        : f.kind === 'payment_collection'
          ? 'payment_collection'
          : 'delayed_order'
    items.push({
      key: `flag-${f.id}`,
      category: cat,
      priority: f.kind === 'competitor_threat' ? 2 : 3,
      title: f.title,
      detail: f.detail?.trim() || `${f.rep?.full_name ?? 'Rep'} · ${f.facility?.name ?? 'Facility'}${f.pharmacy?.name ? ` · ${f.pharmacy.name}` : ''}`,
      source: 'rep_flag',
      occurred_at: f.created_at,
      facility_name: f.facility?.name,
      pharmacy_name: f.pharmacy?.name ?? undefined,
      rep_name: f.rep?.full_name ?? undefined,
      follow_up_id: f.id,
    })
  }

  if (params.governanceItems?.length) {
    for (const g of params.governanceItems) items.push(g)
  }

  items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority
    return new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime()
  })
  return items
}

/** Stock movement rows for a seeded product at a facility (from pharmacy visit audits). */
export function extractSeededProductMovement(params: {
  visits: { submitted_at: string; pharmacy_customer_id: string; stock_audit: Json | null; customers?: { name: string } | null }[]
  productId: string
}): { submitted_at: string; pharmacy_name: string; in_stock: boolean | null }[] {
  const out: { submitted_at: string; pharmacy_name: string; in_stock: boolean | null }[] = []
  for (const v of params.visits) {
    const m = parseStockLineProductIds(v.stock_audit)
    if (!m.has(params.productId)) continue
    out.push({
      submitted_at: v.submitted_at,
      pharmacy_name: v.customers?.name ?? 'Pharmacy',
      in_stock: m.get(params.productId) ?? null,
    })
  }
  out.sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
  return out
}
