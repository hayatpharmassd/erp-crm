import { Link, useParams } from 'react-router-dom'
import { useMemo } from 'react'
import { ArrowLeft, ClipboardList, MapPin, Navigation } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFieldVisits } from '../../modules/hife/useFieldVisit'
import { retailerIntelFromChecklist, retailerIntelFromVisit } from '../../modules/hife/fieldVisitDisplay'
import { useAuth } from '../../hooks/useAuth'
import { effectiveAppRole } from '../../core/custody/custodyAccess'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import { useHifePharmacy } from '../../modules/hife/useHifeCustomer'
import {
  canSeePsychographics,
  isBlindFulfillmentRole,
} from '../../modules/hife/hifeCrmAccess'
import {
  formatGoNoGo,
  parsePenetrationSections,
} from '../../modules/hife/penetrationDisplay'
import { PRODUCT_CATEGORY_LABELS } from '../../modules/hife/fieldVisitTypes'
import LtrBrandFocusStrip from '../../modules/hife/LtrBrandFocusStrip'
import { useLtrProducts } from '../../modules/hife/useLtrProducts'
import type { HifePharmacyAdminRow } from '../../modules/hife/types'

export default function PharmacyProfilePage() {
  const { id } = useParams<{ id: string }>()
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const { data, isLoading, error } = useHifePharmacy(id, effectiveRole)
  const { data: retailerVisits = [] } = useFieldVisits(id ? { customerId: id } : undefined)

  const latestRetailerVisit = useMemo(() => {
    const r = retailerVisits.filter((v) => v.visit_type === 'retailer')
    if (r.length === 0) return undefined
    return [...r].sort((a, b) => (a.visited_at < b.visited_at ? 1 : -1))[0]
  }, [retailerVisits])

  const blind = isBlindFulfillmentRole(effectiveRole) && !canSeePsychographics(effectiveRole)
  const retailerIntel =
    retailerIntelFromVisit(latestRetailerVisit) ?? retailerIntelFromChecklist(data?.penetration_checklist)
  const admin = canSeePsychographics(effectiveRole)
  const adminRow = admin && data ? (data as HifePharmacyAdminRow) : null
  const sections = parsePenetrationSections(data?.penetration_checklist)
  const { data: ltrProducts = [], isLoading: ltrProductsLoading } = useLtrProducts()

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-3xl">
        <Link
          to="/crm"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          HIFE CRM
        </Link>

        {isLoading && (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        )}

        {error && (
          <p className="text-sm text-destructive">{error.message}</p>
        )}

        {data && (
          <>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="text-2xl font-semibold tracking-tight">{data.name}</h1>
                <Badge label="Pharmacy" variant="blue" />
                <Badge label={data.crm_status.replace(/_/g, ' ')} variant="gray" />
              </div>
              {blind && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Blind fulfillment view — linked clinic/HCP identity is hidden (Architecture §3.2).
                </p>
              )}
            </div>

            <section className="rounded-xl border border-border bg-card p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <MapPin className="w-4 h-4" />
                Location & fulfillment
              </h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted-foreground text-xs">Territory</dt>
                  <dd>{data.territory_zone ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">City</dt>
                  <dd>{data.city ?? data.location ?? '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-muted-foreground text-xs">Address</dt>
                  <dd>{data.address_line ?? data.location ?? '—'}</dd>
                </div>
                {data.latitude != null && data.longitude != null && (
                  <div className="sm:col-span-2 flex items-center gap-2 text-primary">
                    <Navigation className="w-4 h-4 shrink-0" />
                    <span className="font-mono text-xs">
                      {data.latitude}, {data.longitude}
                      {data.gps_radius_meters != null && ` · ${data.gps_radius_meters}m unlock radius`}
                    </span>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground text-xs">Contact</dt>
                  <dd>{data.contact_number ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">HIFE code</dt>
                  <dd className="font-mono text-xs">{data.hife_external_code ?? '—'}</dd>
                </div>
              </dl>
            </section>

            <LtrBrandFocusStrip
              products={ltrProducts}
              isLoading={ltrProductsLoading}
              title="Exclusive LTR reference list (pharmacy)"
              className="max-w-none"
            />

            {adminRow?.source_clinic_customer_id && (
              <section className="rounded-xl border border-border bg-muted/30 p-4 text-sm">
                <h2 className="text-sm font-semibold mb-2">Linked clinic (admin only)</h2>
                <Link
                  to={`/crm/clinics/${adminRow.source_clinic_customer_id}`}
                  className="text-primary hover:underline"
                >
                  View source clinic profile →
                </Link>
              </section>
            )}

            <section className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Retailer field intelligence</h2>
                {id && (
                  <Button type="button" variant="secondary" size="sm" asChild>
                    <Link
                      to={`/crm/field-visits/new?type=retailer&customer_id=${id}${latestRetailerVisit?.product_category ? `&category=${latestRetailerVisit.product_category}` : ''}`}
                    >
                      <ClipboardList className="w-4 h-4 mr-1.5" />
                      Log retailer visit
                    </Link>
                  </Button>
                )}
              </div>
              {retailerIntel ? (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  {retailerIntel.productCategory ? (
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground text-xs">Product category focus</dt>
                      <dd>{PRODUCT_CATEGORY_LABELS[retailerIntel.productCategory]}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="text-muted-foreground text-xs">Margin expectation</dt>
                    <dd>
                      {retailerIntel.marginPct != null ? `${retailerIntel.marginPct}%` : '—'}
                      {retailerIntel.marginNotes && (
                        <p className="text-xs text-muted-foreground mt-0.5">{retailerIntel.marginNotes}</p>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-xs">Fastest price range</dt>
                    <dd>{retailerIntel.priceRange ?? '—'}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground text-xs mb-1">Supplier pain points</dt>
                    <dd className="space-y-1 text-xs">
                      {[
                        ['Delivery', retailerIntel.supplierPain.delivery],
                        ['Stock-outs', retailerIntel.supplierPain.stockouts],
                        ['Payment terms', retailerIntel.supplierPain.paymentTerms],
                        ['Support', retailerIntel.supplierPain.support],
                        ['Other', retailerIntel.supplierPain.other],
                      ]
                        .filter(([, v]) => v)
                        .map(([label, v]) => (
                          <p key={label}>
                            <span className="font-medium">{label}:</span> {v}
                          </p>
                        ))}
                      {!retailerIntel.supplierPain.delivery &&
                        !retailerIntel.supplierPain.stockouts &&
                        !retailerIntel.supplierPain.paymentTerms &&
                        !retailerIntel.supplierPain.support &&
                        !retailerIntel.supplierPain.other &&
                        '—'}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No structured retailer visit yet. Use the retailer interview guide (sections A–F).
                </p>
              )}
              {latestRetailerVisit && id && (
                <Link
                  to={`/crm/field-visits/${latestRetailerVisit.id}`}
                  className="text-xs text-primary hover:underline"
                >
                  Open latest retailer field visit →
                </Link>
              )}
            </section>

            <section className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-sm font-semibold mb-3">Legacy penetration checklist</h2>
              <p className="text-xs text-muted-foreground mb-3">
                Older checklist format; new visits should use Field visits (market research).
              </p>
              <p className="text-sm mb-3">
                <span className="text-muted-foreground">Go / no-go: </span>
                <strong>{formatGoNoGo(data.penetration_go_no_go)}</strong>
              </p>
              {adminRow?.penetration_research_notes && (
                <p className="text-sm text-muted-foreground mb-3 whitespace-pre-wrap border-l-2 border-border pl-3">
                  {adminRow.penetration_research_notes}
                </p>
              )}
              {sections.length === 0 ? (
                <p className="text-sm text-muted-foreground">No checklist data recorded yet.</p>
              ) : (
                <ul className="space-y-2">
                  {sections.map((s) => (
                    <li key={s.id} className="text-sm border-b border-border/60 pb-2 last:border-0">
                      <span className="font-medium">{s.title}</span>
                      <p className="text-xs text-muted-foreground mt-0.5">{s.summary}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </HifeCrmGate>
  )
}
