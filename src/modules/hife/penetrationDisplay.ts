import type { Json } from '../../types/database'

export interface PenetrationSection {
  id: string
  title: string
  summary: string
}

const SECTION_LABELS: Record<string, string> = {
  market_size: 'Market size & growth',
  regulatory: 'Regulatory requirements',
  patient_insights: 'Patient insights',
  prescriber_insights: 'Prescriber insights',
  pharmacy_channel: 'Pharmacy / retail channel',
  distributor: 'Distributor assessment',
  competitor_mapping: 'Competitor mapping',
  pricing_margins: 'Pricing & margins',
  supply_chain: 'Supply chain & logistics',
  marketing_landscape: 'Marketing & promotion',
  barriers: 'Barriers to entry',
  opportunities: 'Opportunities',
  go_no_go_items: 'Go / no-go decision',
}

function summarizeValue(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'string') return value.trim() || '—'
  if (typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>
    const parts = Object.entries(o)
      .filter(([, v]) => v != null && v !== '')
      .slice(0, 4)
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${summarizeValue(v)}`)
    return parts.length ? parts.join(' · ') : '—'
  }
  return String(value)
}

export function parsePenetrationSections(checklist: Json | null | undefined): PenetrationSection[] {
  if (!checklist || typeof checklist !== 'object' || Array.isArray(checklist)) return []
  const o = checklist as Record<string, unknown>
  return Object.keys(SECTION_LABELS)
    .filter((id) => id in o)
    .map((id) => ({
      id,
      title: SECTION_LABELS[id] ?? id,
      summary: summarizeValue(o[id]),
    }))
}

export function formatGoNoGo(value: string | null | undefined): string {
  if (!value) return 'Not set'
  return value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
