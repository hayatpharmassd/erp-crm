import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ClipboardList, MapPin, Navigation, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '../../hooks/useAuth'
import { effectiveAppRole } from '../../core/custody/custodyAccess'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import { Button } from '@/components/ui/button'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import HifeBattlecardPanel from '../../modules/hife/HifeBattlecardPanel'
import HifePsychographicsPanel from '../../modules/hife/HifePsychographicsPanel'
import { useHifeClinic, invalidateHifeCustomer } from '../../modules/hife/useHifeCustomer'
import {
  canBypassClinicGeoFence,
  canSeePsychographics,
} from '../../modules/hife/hifeCrmAccess'
import {
  formatGoNoGo,
  parsePenetrationSections,
} from '../../modules/hife/penetrationDisplay'
import type { HifeClinicAdminRow } from '../../modules/hife/types'
import { useClinicGeoProximity } from '../../modules/hife/useClinicGeoProximity'
import { cn, getErrorMessage } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import ClinicCommitmentForm from '../../modules/hife/ClinicCommitmentForm'
import LtrBrandFocusStrip from '../../modules/hife/LtrBrandFocusStrip'
import { useLtrProducts } from '../../modules/hife/useLtrProducts'
import { useMyEmployee } from '../../modules/hife/useMyEmployee'

function GeoLockedChrome({
  unlocked,
  children,
  subtitle,
}: {
  unlocked: boolean
  subtitle?: string
  children: React.ReactNode
}) {
  return (
    <div className="relative rounded-xl border border-border bg-card overflow-hidden">
      <div className={cn(!unlocked && 'blur-[6px] pointer-events-none select-none opacity-65')}>{children}</div>
      {!unlocked && subtitle && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-background/15">
          <p className="text-sm font-medium text-center max-w-xs text-foreground">{subtitle}</p>
        </div>
      )}
    </div>
  )
}

export default function ClinicProfilePage() {
  const { id } = useParams<{ id: string }>()
  const { profile, role, session, user } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const { data, isLoading, error } = useHifeClinic(id, effectiveRole)
  const { data: myEmployee } = useMyEmployee(user?.id)
  const { data: ltrProducts = [], isLoading: ltrProductsLoading } = useLtrProducts()

  const showPsychographics = canSeePsychographics(effectiveRole)
  const adminRow = showPsychographics && data ? (data as HifeClinicAdminRow) : null

  const strategy =
    data?.detailing_strategy ?? 'Detailing strategy: Balanced clinical and supply message.'
  const sections = parsePenetrationSections(data?.penetration_checklist)

  const geoBypass = canBypassClinicGeoFence(effectiveRole)

  const geo = useClinicGeoProximity({
    clinicLat: data?.latitude ?? null,
    clinicLng: data?.longitude ?? null,
    radiusMeters: data?.gps_radius_meters ?? 200,
    watch: !!(data && !geoBypass && data.latitude != null && data.longitude != null),
  })

  const unlocked = geoBypass || geo.withinRadius

  async function verifyLocation() {
    if (!id) return
    const run = async (position: GeolocationPosition) => {
      const { error: rpcErr } = await supabase.rpc('verify_clinic_gps', {
        p_clinic_id: id,
        p_lat: position.coords.latitude,
        p_lng: position.coords.longitude,
        p_allow_executive_bypass: true,
      })
      if (rpcErr) throw rpcErr
      invalidateHifeCustomer(id)
      toast.success('Location verified and recorded.')
    }

    try {
      if (!navigator.geolocation) {
        toast.error('Geolocation is not available in this browser.')
        return
      }
      await new Promise<void>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          async (pos) => {
            try {
              await run(pos)
              resolve()
            } catch (e) {
              reject(e)
            }
          },
          (e) => reject(new Error(e.message || 'Could not read GPS')),
          { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
        )
      })
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const geoHint =
    geo.status === 'denied'
      ? 'Allow location in the browser to unlock CRM details.'
      : geo.status === 'unsupported'
        ? 'GPS is unavailable here — use HTTPS and a GPS-capable device.'
        : geo.status === 'noclinic'
          ? 'This clinic has no registered coordinates; geo-fencing cannot apply.'
          : !unlocked
            ? `Move within ${data?.gps_radius_meters ?? 200} m of registered coordinates to unlock detail.`
            : null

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

        {error && <p className="text-sm text-destructive">{error.message}</p>}

        {data && (
          <>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <h1 className="text-2xl font-semibold tracking-tight">{data.name}</h1>
                <Badge label="Clinic / HCP" variant="purple" />
                <Badge label={data.crm_status.replace(/_/g, ' ')} variant="gray" />
              </div>
              <p className="text-xs text-muted-foreground">
                HCP profile — Architecture §2.1: only the site name and registered GPS stay visible until you are within
                the unlock radius ({data.gps_radius_meters ?? 200} m){geoBypass ? ' (executive bypass).' : '.'}
              </p>
              {id && (
                <Link
                  to={`/crm/field-visits/new?type=customer&customer_id=${id}`}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline mt-2"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  Log customer field visit
                </Link>
              )}
            </div>

            {/* Always visible: registered GPS + verify */}
            <section className="rounded-xl border border-border bg-card p-4 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Navigation className="w-4 h-4" />
                Registered coordinates
              </h2>
              {data.latitude != null && data.longitude != null ? (
                <p className="font-mono text-xs text-primary">
                  {data.latitude}, {data.longitude}
                </p>
              ) : (
                <p className="text-sm text-amber-700 dark:text-amber-400">No GPS on file for this clinic.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={verifyLocation}>
                  <ShieldCheck className="w-4 h-4 mr-1.5" />
                  Verify location
                </Button>
                {data.gps_verified_at && (
                  <span className="text-xs text-muted-foreground">
                    Last verified {new Date(data.gps_verified_at).toLocaleString()}
                  </span>
                )}
              </div>
              {!geoBypass && data.latitude != null && data.longitude != null && (
                <p className="text-xs text-muted-foreground">
                  Your device:{' '}
                  {geo.distanceM != null ? (
                    <>
                      ~{Math.round(geo.distanceM)} m from site
                      {geo.accuracyM != null ? ` (±${Math.round(geo.accuracyM)} m)` : ''}
                    </>
                  ) : (
                    <span className="capitalize">{geo.status.replace(/_/g, ' ')}</span>
                  )}
                </p>
              )}
              {geoHint && <p className="text-xs text-amber-800 dark:text-amber-300">{geoHint}</p>}
            </section>

            <GeoLockedChrome
              unlocked={unlocked}
              subtitle={geoHint ?? 'On-site GPS unlock required for clinic intelligence.'}
            >
              <div className="p-4 space-y-4">
                <HifeBattlecardPanel strategy={strategy}>
                  <LtrBrandFocusStrip
                    products={ltrProducts}
                    isLoading={ltrProductsLoading}
                    title="Promoted LTR brands (detailing focus)"
                  />
                </HifeBattlecardPanel>

                {showPsychographics && adminRow && (
                  <HifePsychographicsPanel
                    hustleIndex={adminRow.hustle_index}
                    academicPride={adminRow.academic_pride}
                    integrityScore={adminRow.integrity_score}
                  />
                )}

                <section className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                  <h2 className="text-sm font-semibold flex items-center gap-2">
                    <MapPin className="w-4 h-4" />
                    Site details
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
                    {data.contact_number && (
                      <div className="sm:col-span-2">
                        <dt className="text-muted-foreground text-xs">Contact</dt>
                        <dd>{data.contact_number}</dd>
                      </div>
                    )}
                  </dl>
                </section>

                <section className="rounded-xl border border-border bg-muted/20 p-4">
                  <h2 className="text-sm font-semibold mb-3">Market penetration research</h2>
                  <p className="text-sm mb-3">
                    <span className="text-muted-foreground">Go / no-go: </span>
                    <strong>{formatGoNoGo(data.penetration_go_no_go)}</strong>
                  </p>
                  {data.penetration_research_notes && (
                    <p className="text-sm text-muted-foreground mb-3 whitespace-pre-wrap border-l-2 border-border pl-3">
                      {data.penetration_research_notes}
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

                <section className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                  <h2 className="text-sm font-semibold">MR commitment (blind SR push)</h2>
                  <p className="text-xs text-muted-foreground">
                    Log demand at this clinic. The assigned Sales Rep for the pharmacy receives a push with{' '}
                    <strong>pharmacy name and quantity only</strong>.
                  </p>
                  <ClinicCommitmentForm
                    clinicCustomerId={data.id}
                    mrEmployee={myEmployee ?? null}
                    disabled={!unlocked}
                  />
                </section>
              </div>
            </GeoLockedChrome>
          </>
        )}
      </div>
    </HifeCrmGate>
  )
}
