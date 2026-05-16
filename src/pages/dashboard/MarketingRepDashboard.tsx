import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Megaphone, MapPin, Stethoscope } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { isCommercialOrgOversight } from '../../core/custody/custodyAccess'
import { useMyEmployee } from '../../modules/hife/useMyEmployee'
import { supabase } from '../../lib/supabase'
import StatCard from '@/components/ui/StatCard'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import { cn, formatDate } from '@/lib/utils'
import { QuickAction, RepHero, SetupEmployeeCallout, InactivePayrollEmployeeCallout } from './commercial/repDashboardUi'
import MorningSetupWidget from '../../modules/hife/dailyFlow/MorningSetupWidget'
import ServiceWarningStrip from '@/modules/governance/ServiceWarningStrip'

type CommitmentRow = {
  id: string
  status: string
  product_name: string | null
  quantity: number | null
  created_at: string
  pharmacy_customer_id: string | null
  clinic_customer_id: string | null
}

export default function MarketingRepDashboard() {
  const { profile, effectiveRole } = useAuth()
  const { data: myEmployee, isLoading: empLoading } = useMyEmployee(profile?.id)

  const oversightMode = isCommercialOrgOversight(effectiveRole)
  const repEmployeeId =
    oversightMode ? null : myEmployee && myEmployee.is_active === true ? myEmployee.id : null

  const { data: clinicTerritory = [], isLoading: terrLoading } = useQuery({
    queryKey: ['marketing_rep_clinics', oversightMode ? 'org' : repEmployeeId],
    enabled: oversightMode || !!repEmployeeId,
    queryFn: async () => {
      let q = supabase
        .from('customers')
        .select('id, name, crm_status, territory_zone, city, gps_verified_at')
        .eq('customer_type', 'clinic')
        .is('deleted_at', null)
      if (!oversightMode) {
        q = q.eq('assigned_mr_employee_id', repEmployeeId!)
      }
      const { data, error } = await q.order('name').limit(oversightMode ? 300 : 500)
      if (error) throw error
      return data ?? []
    },
  })

  const { data: myCommitments = [], isLoading: commitLoading } = useQuery({
    queryKey: ['marketing_rep_commitments', oversightMode ? 'org' : repEmployeeId],
    enabled: oversightMode || !!repEmployeeId,
    queryFn: async (): Promise<CommitmentRow[]> => {
      let q = supabase
        .from('crm_commitments')
        .select(
          'id, status, product_name, quantity, created_at, pharmacy_customer_id, clinic_customer_id',
        )
      if (!oversightMode) {
        q = q.eq('employee_id', repEmployeeId!)
      }
      const { data, error } = await q.order('created_at', { ascending: false }).limit(oversightMode ? 45 : 30)
      if (error) throw error
      return (data ?? []) as CommitmentRow[]
    },
  })

  const { data: visitCount = 0, isLoading: visitLoading } = useQuery({
    queryKey: ['marketing_rep_field_visits_30d', profile?.id],
    enabled: !!profile?.id,
    queryFn: async () => {
      const since = new Date()
      since.setDate(since.getDate() - 30)
      const iso = since.toISOString().slice(0, 10)
      const { count, error } = await supabase
        .from('crm_field_visits')
        .select('id', { count: 'exact', head: true })
        .eq('created_by', profile!.id)
        .gte('visited_at', iso)
      if (error) throw error
      return count ?? 0
    },
  })

  const { data: seedingPipeline = 0 } = useQuery({
    queryKey: ['marketing_rep_ugc_pipeline'],
    queryFn: async () => {
      const { count, error } = await supabase
        .from('crm_pharmacy_ugc_tracking')
        .select('id', { count: 'exact', head: true })
        .neq('status', 'ugc_collected')
      if (error) throw error
      return count ?? 0
    },
  })

  const clinicsNeedGps = useMemo(
    () => clinicTerritory.filter((c) => !c.gps_verified_at).length,
    [clinicTerritory],
  )
  const openCommitments = myCommitments.filter((c) => c.status === 'open')

  const loadingShell = oversightMode ? terrLoading : empLoading || (!!repEmployeeId && terrLoading)

  return (
    <div className="space-y-8 max-w-6xl">
      <RepHero
        eyebrow="Marketing workspace"
        title={`Hi, ${profile?.full_name?.split(' ')[0] ?? 'there'}`}
        subtitle={
          oversightMode
            ? 'Organization overview — clinics, commitments, seeding and field visits without a payroll-linked employee row.'
            : 'Clinic demand generation, field intelligence, seeding / UGC programs, and MR→SR commitments in one command view.'
        }
        gradientFrom="from-violet-600"
        gradientTo="to-fuchsia-900"
        badge={oversightMode ? 'Admin / exec · Marketing' : 'Marketing Representative'}
      />

      {!oversightMode && !empLoading && myEmployee && myEmployee.is_active === false ? (
        <InactivePayrollEmployeeCallout fullName={myEmployee.full_name} />
      ) : null}

      {!oversightMode && !empLoading && !myEmployee ? (
        <SetupEmployeeCallout roleLabel="marketing representative" profileId={profile?.id} />
      ) : null}

      {!oversightMode && repEmployeeId ? <MorningSetupWidget variant="mr" /> : null}

      {!oversightMode && profile?.id ? <ServiceWarningStrip profileId={profile.id} className="max-w-6xl" /> : null}

      {loadingShell ? (
        <div className="flex justify-center py-16">
          <Spinner size="md" />
        </div>
      ) : oversightMode || repEmployeeId ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            <StatCard
              label="Clinics / HCP"
              value={String(clinicTerritory.length)}
              sub={
                oversightMode
                  ? 'Org clinics (truncated preview — open CRM for full list)'
                  : 'Assigned MR accounts'
              }
              className="border-violet-500/20 bg-gradient-to-br from-violet-50/60 to-card"
            />
            <StatCard
              label="GPS to verify"
              value={String(clinicsNeedGps)}
              sub="On-site unlock for intel"
              className={
                clinicsNeedGps > 0 ? 'border-amber-500/25 bg-amber-50/40' : undefined
              }
            />
            <StatCard
              label="Open commitments"
              value={String(openCommitments.length)}
              sub="MR → pharmacy handoffs"
            />
            <StatCard
              label="Field visits (30d)"
              value={visitLoading ? '—' : String(visitCount)}
              sub="Market research activity"
            />
            <StatCard label="Seeding pipeline" value={String(seedingPipeline)} sub="UGC rows in flight" />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
            <section className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 bg-muted/25">
                <div className="flex items-center gap-2 min-w-0">
                  <Megaphone className="w-4 h-4 text-primary shrink-0" aria-hidden />
                  <h2 className="text-sm font-semibold tracking-tight truncate">
                    {oversightMode ? 'Recent commitments (organization)' : 'Recent commitments'}
                  </h2>
                </div>
                {commitLoading ? <Spinner size="sm" /> : null}
              </div>
              <ul className="divide-y divide-border max-h-[320px] overflow-y-auto">
                {myCommitments.length === 0 ? (
                  <li className="px-4 py-10 text-center text-sm text-muted-foreground">
                    Log demand from a clinic profile to create MR→SR commitments. They route fulfillment to the mapped
                    pharmacy zone.
                  </li>
                ) : (
                  myCommitments.map((c) => (
                    <li key={c.id} className="px-4 py-3 hover:bg-muted/30 transition-colors">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">
                            {c.product_name?.trim() || 'Commitment'}
                            {typeof c.quantity === 'number' ? (
                              <span className="text-muted-foreground font-normal"> × {c.quantity}</span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-1">
                            {formatDate(c.created_at)} ·{' '}
                            <span className="capitalize">{c.status.replace(/_/g, ' ')}</span>
                          </p>
                        </div>
                        <Badge
                          label={c.status === 'open' ? 'Open' : c.status === 'fulfilled' ? 'Done' : c.status}
                          variant={c.status === 'fulfilled' ? 'green' : c.status === 'open' ? 'amber' : 'gray'}
                        />
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </section>

            <div className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground px-0.5">
                Playbooks
              </h3>
              <div className="grid gap-2">
                <QuickAction
                  to="/crm"
                  title="HIFE CRM — Clinics"
                  description="Detailing strategy, penetration checklist, demand capture."
                  emphasized
                />
                <QuickAction
                  to="/crm/field-visits/new?type=customer"
                  title="New field visit"
                  description="Structured market research (customer / retailer / distributor)."
                />
                <QuickAction
                  to="/crm/ugc"
                  title="Product seeding tracker"
                  description="Influencer &amp; partner agreements with pharmacies."
                />
                <QuickAction
                  to="/crm/evening-rollup"
                  title="Evening rollup"
                  description="Daily pharmacy + doctor summary sync for leadership dashboards."
                />
                <QuickAction to="/expenses" title="Expense claims" description="Field marketing receipts." />
              </div>
            </div>
          </div>

          {clinicTerritory.length > 0 ? (
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Stethoscope className="w-4 h-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold tracking-tight">{oversightMode ? 'Clinics preview' : 'Your clinics'}</h2>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {clinicTerritory.slice(0, 8).map((c) => (
                  <Link
                    key={c.id}
                    to={`/crm/clinics/${c.id}`}
                    className={cn(
                      'flex flex-col gap-0.5 rounded-xl border border-border bg-card px-3 py-2.5',
                      'hover:border-primary/35 hover:bg-primary/5 transition-colors text-sm',
                    )}
                  >
                    <span className="font-medium truncate">{c.name}</span>
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1 truncate">
                      <MapPin className="w-3 h-3 shrink-0" />
                      {[c.territory_zone, c.city].filter(Boolean).join(' · ') || 'Territory TBD'}
                      {!c.gps_verified_at ? (
                        <span className="text-amber-700 ml-1">· GPS pending</span>
                      ) : null}
                    </span>
                  </Link>
                ))}
              </div>
              {clinicTerritory.length > 8 ? (
                <Link to="/crm" className="inline-block mt-3 text-xs font-medium text-primary hover:underline">
                  Open full CRM list →
                </Link>
              ) : null}
            </section>
          ) : (
            <p className="text-sm text-muted-foreground rounded-xl border border-dashed border-border px-4 py-6 text-center">
              {oversightMode
                ? 'No clinic customers in CRM yet, or list is empty.'
                : (
                    <>
                      No clinics are assigned to your employee record yet. HR should set <strong>assigned MR</strong>{' '}
                      on clinic customer records to activate this view.
                    </>
                  )}
            </p>
          )}
        </>
      ) : null}
    </div>
  )
}
