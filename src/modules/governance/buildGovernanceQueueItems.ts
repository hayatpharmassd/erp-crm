import type { ManagerQueueItem } from '@/modules/hife/manager/followUpQueue'

export type FleetVehicleGovernanceRow = {
  id: string
  label: string
  plate: string | null
  country_code: string
  insurance_expiry: string | null
  sticker_expiry: string | null
  fire_extinguisher_expiry?: string | null
  assigned_profile_id: string | null
  last_odometer_km?: number | null
  last_service_km?: number | null
  assignee?: { full_name: string | null } | null
}

export type ContractAssignmentGovernanceRow = {
  id: string
  expires_at: string
  signed_at: string | null
  profile_id: string
  rep?: { full_name: string | null } | null
  template?: { title: string; country_code: string } | null
}

/** Inclusive window [today, horizonEnd] on calendar dates (ISO yyyy-mm-dd). */
function inWindow(iso: string | null, today: string, horizonEnd: string): boolean {
  if (!iso) return false
  const d = iso.slice(0, 10)
  return d >= today && d <= horizonEnd
}

/**
 * Zero-cost governance: fleet insurance/sticker + HR contract assignment expiries
 * surface on the Sales Manager follow-up queue (next 30 days, Juba calendar day).
 */
export function buildGovernanceQueueItems(params: {
  fleet: FleetVehicleGovernanceRow[]
  contracts: ContractAssignmentGovernanceRow[]
  today: string
  horizonEnd: string
}): ManagerQueueItem[] {
  const items: ManagerQueueItem[] = []

  for (const v of params.fleet) {
    const rep = v.assignee?.full_name?.trim() || 'Unassigned'
    const odo = v.last_odometer_km != null ? Number(v.last_odometer_km) : null
    const svc = v.last_service_km != null ? Number(v.last_service_km) : null
    if (odo != null && svc != null && odo - svc > 4500) {
      items.push({
        key: `gov-svc-${v.id}`,
        category: 'governance_service_due',
        priority: 0,
        title: `Service due soon · ${v.label}`,
        detail: `${rep} · Odometer ${odo.toLocaleString()} vs last service at ${svc.toLocaleString()} km (>4,500 km). Coordinate workshop.`,
        source: 'governance',
        occurred_at: new Date().toISOString(),
        rep_name: rep !== 'Unassigned' ? rep : undefined,
        href: '/fleet/admin',
      })
    }
    if (inWindow(v.insurance_expiry, params.today, params.horizonEnd)) {
      items.push({
        key: `gov-ins-${v.id}`,
        category: 'governance_fleet_insurance',
        priority: 0,
        title: `Fleet insurance · ${v.label} (${v.country_code})`,
        detail: `${rep} · Plate ${v.plate ?? '—'} · Expires ${v.insurance_expiry}`,
        source: 'governance',
        occurred_at: `${v.insurance_expiry!.slice(0, 10)}T12:00:00.000Z`,
        rep_name: rep !== 'Unassigned' ? rep : undefined,
      })
    }
    if (inWindow(v.sticker_expiry, params.today, params.horizonEnd)) {
      items.push({
        key: `gov-stk-${v.id}`,
        category: 'governance_fleet_sticker',
        priority: 0,
        title: `Road sticker / inspection · ${v.label} (${v.country_code})`,
        detail: `${rep} · Plate ${v.plate ?? '—'} · Expires ${v.sticker_expiry}`,
        source: 'governance',
        occurred_at: `${v.sticker_expiry!.slice(0, 10)}T12:00:00.000Z`,
        rep_name: rep !== 'Unassigned' ? rep : undefined,
      })
    }
    const fireExp = v.fire_extinguisher_expiry ?? null
    if (inWindow(fireExp, params.today, params.horizonEnd)) {
      items.push({
        key: `gov-fire-${v.id}`,
        category: 'governance_fleet_fire_extinguisher',
        priority: 0,
        title: `Fire extinguisher · ${v.label} (${v.country_code})`,
        detail: `${rep} · Due / expires ${fireExp}`,
        source: 'governance',
        occurred_at: `${fireExp!.slice(0, 10)}T12:00:00.000Z`,
        rep_name: rep !== 'Unassigned' ? rep : undefined,
      })
    }
  }

  for (const c of params.contracts) {
    if (!inWindow(c.expires_at, params.today, params.horizonEnd)) continue
    const rep = c.rep?.full_name?.trim() || 'Rep'
    const ttl = c.template?.title ?? 'Contract'
    const cc = c.template?.country_code ?? ''
    const status = c.signed_at ? 'Renewal / archive' : 'Signature required'
    items.push({
      key: `gov-contract-${c.id}`,
      category: 'governance_contract',
      priority: 1,
      title: `${ttl}${cc ? ` · ${cc}` : ''}`,
      detail: `${status} · ${rep} · Expires ${c.expires_at.slice(0, 10)}`,
      source: 'governance',
      occurred_at: `${c.expires_at.slice(0, 10)}T12:00:00.000Z`,
      rep_name: rep,
      href: '/hr/sign-contract',
    })
  }

  return items
}
