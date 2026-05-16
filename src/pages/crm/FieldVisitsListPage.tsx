import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ClipboardList, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import { useFieldVisits } from '../../modules/hife/useFieldVisit'
import {
  FIELD_VISIT_TYPE_LABELS,
  PRODUCT_CATEGORY_LABELS,
  type FieldVisitType,
} from '../../modules/hife/fieldVisitTypes'
import { normalizeProductCategory } from '../../modules/hife/useFieldVisit'
import Spinner from '@/components/ui/Spinner'
import EmptyState from '@/components/ui/EmptyState'

const TYPES: (FieldVisitType | 'all')[] = ['all', 'customer', 'retailer', 'distributor', 'competitor']

export default function FieldVisitsListPage() {
  const [filter, setFilter] = useState<FieldVisitType | 'all'>('all')
  const { data: rows = [], isLoading, error } = useFieldVisits(
    filter === 'all' ? undefined : { type: filter },
  )

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-4xl">
        <Link
          to="/crm"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          HIFE CRM
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
              <ClipboardList className="w-7 h-7 text-primary" />
              Field visits
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Customer, retailer, distributor, and competitor intelligence — HIFE Market Research guides.
            </p>
          </div>
          <Button asChild>
            <Link to="/crm/field-visits/new?type=retailer">
              <Plus className="w-4 h-4 mr-1.5" />
              New visit
            </Link>
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          {TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={
                filter === t
                  ? 'rounded-lg border border-primary bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary'
                  : 'rounded-lg border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground'
              }
            >
              {t === 'all' ? 'All' : FIELD_VISIT_TYPE_LABELS[t].split('(')[0].trim()}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          {(Object.keys(FIELD_VISIT_TYPE_LABELS) as FieldVisitType[]).map((t) => (
            <Link
              key={t}
              to={`/crm/field-visits/new?type=${t}`}
              className="text-primary hover:underline"
            >
              + {FIELD_VISIT_TYPE_LABELS[t].split('(')[0].trim()}
            </Link>
          ))}
        </div>

        {error && (
          <p className="text-sm text-destructive">
            {(error as Error).message.includes('crm_field_visits')
              ? 'Run migration 20260528120000_crm_field_visits.sql (supabase db push).'
              : (error as Error).message}
          </p>
        )}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState message="No field visits recorded yet. Start with a retailer or customer interview." />
        ) : (
          <div className="rounded-xl border border-border bg-card overflow-hidden divide-y divide-border">
            {rows.map((r) => (
              <Link
                key={r.id}
                to={`/crm/field-visits/${r.id}`}
                className="block px-4 py-3 hover:bg-muted/40 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-sm">
                    {FIELD_VISIT_TYPE_LABELS[r.visit_type]}
                  </p>
                  <span className="text-xs text-muted-foreground">{r.visited_at}</span>
                </div>
                <p className="text-[11px] text-primary/90 font-medium mt-0.5">
                  {PRODUCT_CATEGORY_LABELS[normalizeProductCategory(r.product_category ?? null)]}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {[r.location, r.participant_label, r.competitor_brand].filter(Boolean).join(' · ') ||
                    'No location label'}
                </p>
                {r.visit_type === 'retailer' && r.retailer_margin_expectation_pct != null && (
                  <p className="text-xs mt-1">
                    Margin expectation: <strong>{r.retailer_margin_expectation_pct}%</strong>
                  </p>
                )}
                {r.interviewer_takeaway && (
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{r.interviewer_takeaway}</p>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </HifeCrmGate>
  )
}
