import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Package, Store, Zap } from 'lucide-react'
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
  fulfillment_notified_at: string | null
  created_at: string
  pharmacy_customer_id: string | null
}

export default function SalesRepDashboard() {
  const { profile, effectiveRole } = useAuth()
  const { data: myEmployee, isLoading: empLoading } = useMyEmployee(profile?.id)

  const oversightMode = isCommercialOrgOversight(effectiveRole)
  const repEmployeeId =
    oversightMode ? null : myEmployee && myEmployee.is_active === true ? myEmployee.id : null

  const { data: pharmacyTerritory = [], isLoading: terrLoading } = useQuery({
    queryKey: ['sales_rep_pharmacies', oversightMode ? 'org' : repEmployeeId],
    enabled: oversightMode || !!repEmployeeId,
    queryFn: async () => {
      let q = supabase
        .from('customers')
        .select('id, name, crm_status')
        .eq('customer_type', 'pharmacy')
        .is('deleted_at', null)
      if (!oversightMode) {
        q = q.eq('assigned_sr_employee_id', repEmployeeId!)
      }
      const { data, error } = await q.order('name').limit(oversightMode ? 300 : 500)
      if (error) throw error
      return data ?? []
    },
  })

  const pharmacyIds = useMemo(() => pharmacyTerritory.map((p) => p.id), [pharmacyTerritory])

  const { data: handoffs = [], isLoading: handoffLoading } = useQuery({
    queryKey: [
      'sales_rep_commitments',
      oversightMode ? 'org' : 'rep',
      oversightMode ? null : repEmployeeId,
    ],
    enabled: oversightMode || pharmacyIds.length > 0,
    queryFn: async (): Promise<CommitmentRow[]> => {
      const q = supabase
        .from('crm_commitments')
        .select(
          'id, status, product_name, quantity, fulfillment_notified_at, created_at, pharmacy_customer_id',
        )
        .neq('status', 'cancelled')

      const { data, error } = oversightMode
        ? await q.order('created_at', { ascending: false }).limit(50)
        : await q.in('pharmacy_customer_id', pharmacyIds).order('created_at', { ascending: false }).limit(40)

      if (error) throw error
      return (data ?? []) as CommitmentRow[]
    },
  })

  const handoffPharmIds = useMemo(() => {
    const s = new Set<string>()
    for (const h of handoffs) {
      if (h.pharmacy_customer_id) s.add(h.pharmacy_customer_id)
    }
    return [...s].sort((a, b) => a.localeCompare(b))
  }, [handoffs])

  const { data: handoffPharmNames = [] } = useQuery({
    queryKey: ['sales_rep_handoff_pharm_names', handoffPharmIds.join(',')],
    enabled: oversightMode && handoffPharmIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from('customers').select('id, name').in('id', handoffPharmIds)
      if (error) throw error
      return data ?? []
    },
  })

  const openHandoffs = handoffs.filter((h) => h.status === 'open')
  const awaitingNotify = openHandoffs.filter((h) => !h.fulfillment_notified_at)
  const pharmacyName = useMemo(() => {
    const m = new Map(pharmacyTerritory.map((p) => [p.id, p.name]))
    if (oversightMode) {
      for (const row of handoffPharmNames) {
        m.set(row.id, row.name)
      }
    }
    return m
  }, [pharmacyTerritory, oversightMode, handoffPharmNames])

  const loadingShell = oversightMode ? terrLoading : empLoading || (!!repEmployeeId && terrLoading)

  return (
    <div className="space-y-8 max-w-6xl">
      <RepHero
        eyebrow="Sales workspace"
        title={`Hi, ${profile?.full_name?.split(' ')[0] ?? 'there'}`}
        subtitle={
          oversightMode
            ? 'Organization view — pharmacies and fulfillment queue across all SR zones.'
            : 'Your pharmacy territory, clinic-to-pharmacy fulfillment handoffs, and quick paths to HIFE CRM — built for field efficiency.'
        }
        gradientFrom="from-emerald-600"
        gradientTo="to-teal-800"
        badge={oversightMode ? 'Admin / exec · Sales' : 'Sales Representative'}
      />

      {!oversightMode && !empLoading && myEmployee && myEmployee.is_active === false ? (
        <InactivePayrollEmployeeCallout fullName={myEmployee.full_name} />
      ) : null}

      {!oversightMode && !empLoading && !myEmployee ? (
        <SetupEmployeeCallout roleLabel="sales representative" profileId={profile?.id} />
      ) : null}

      {!oversightMode && repEmployeeId ? <MorningSetupWidget variant="sr" /> : null}

      {!oversightMode && profile?.id ? <ServiceWarningStrip profileId={profile.id} className="max-w-6xl" /> : null}

      {loadingShell ? (
        <div className="flex justify-center py-16">
          <Spinner size="md" />
        </div>
      ) : oversightMode || repEmployeeId ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Pharmacies in territory"
              value={String(pharmacyTerritory.length)}
              sub={oversightMode ? 'Org preview — see CRM for full territory' : 'Assigned to you in CRM'}
              className="border-emerald-500/20 bg-gradient-to-br from-emerald-50/50 to-card"
            />
            <StatCard
              label="Open handoffs"
              value={String(openHandoffs.length)}
              sub="Fulfillment queue"
              className={openHandoffs.length > 0 ? 'border-amber-500/25 bg-amber-50/40' : undefined}
            />
            <StatCard
              label="Awaiting push"
              value={String(awaitingNotify.length)}
              sub="Not yet notified for blind fulfillment"
              className={
                awaitingNotify.length > 0
                  ? 'border-primary/30 bg-primary/5'
                  : 'border-border'
              }
            />
            <StatCard
              label="Active pipeline"
              value={String(handoffs.length)}
              sub="Recent MR→SR rows (all states)"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
            <section className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 bg-muted/25">
                <div className="flex items-center gap-2 min-w-0">
                  <Package className="w-4 h-4 text-primary shrink-0" aria-hidden />
                  <h2 className="text-sm font-semibold tracking-tight truncate">
                    {oversightMode ? 'Fulfillment queue (organization)' : 'Fulfillment queue'}
                  </h2>
                </div>
                {handoffLoading ? (
                  <Spinner size="sm" />
                ) : (
                  <span className="text-xs text-muted-foreground tabular-nums">{openHandoffs.length} open</span>
                )}
              </div>
              <ul className="divide-y divide-border max-h-[340px] overflow-y-auto">
                {openHandoffs.length === 0 ? (
                  <li className="px-4 py-10 text-center text-sm text-muted-foreground">
                    No open clinic handoffs for your pharmacies. When marketing logs demand, items appear here with product
                    SKUs for blind fulfillment.
                  </li>
                ) : (
                  openHandoffs.map((h) => {
                    const pharm = h.pharmacy_customer_id ? pharmacyName.get(h.pharmacy_customer_id) : null
                    return (
                      <li key={h.id} className="px-4 py-3 hover:bg-muted/30 transition-colors">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate">
                              {h.product_name?.trim() || 'Fulfillment'}
                              {typeof h.quantity === 'number' ? (
                                <span className="text-muted-foreground font-normal"> × {h.quantity}</span>
                              ) : null}
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5 truncate">{pharm ?? 'Pharmacy'}</p>
                            <p className="text-[11px] text-muted-foreground/80 mt-1">
                              Logged {formatDate(h.created_at)}{' '}
                              {h.fulfillment_notified_at ? (
                                <span className="text-emerald-600">· push sent</span>
                              ) : (
                                <span className="text-amber-700">· awaiting fulfillment notice</span>
                              )}
                            </p>
                          </div>
                          <Badge
                            label={h.fulfillment_notified_at ? 'In motion' : 'Action'}
                            variant={h.fulfillment_notified_at ? 'green' : 'amber'}
                          />
                        </div>
                      </li>
                    )
                  })
                )}
              </ul>
            </section>

            <div className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground px-0.5">Shortcuts</h3>
              <div className="grid gap-2">
                <QuickAction
                  to="/crm"
                  title="HIFE CRM — Pharmacies"
                  description="Territory list, stock tasks, and blind fulfillment context."
                  emphasized
                />
                <QuickAction
                  to="/profile"
                  title="Expo push token"
                  description="Receive blind fulfillment alerts on your device."
                />
                <QuickAction
                  to="/crm/evening-rollup"
                  title="Evening rollup"
                  description="Submit today&apos;s pharmacy + doctor summary for managers."
                />
                <QuickAction to="/expenses" title="Expense claims" description="Submit travel &amp; field spend." />
              </div>
            </div>
          </div>

          {pharmacyTerritory.length > 0 ? (
            <section>
              <div className="flex items-center gap-2 mb-3">
                <Store className="w-4 h-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold tracking-tight">{oversightMode ? 'Pharmacies preview' : 'Your pharmacies'}</h2>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {pharmacyTerritory.slice(0, 8).map((p) => (
                  <Link
                    key={p.id}
                    to={`/crm/pharmacies/${p.id}`}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5',
                      'hover:border-primary/35 hover:bg-primary/5 transition-colors text-sm',
                    )}
                  >
                    <span className="font-medium truncate">{p.name}</span>
                    <Zap className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden />
                  </Link>
                ))}
              </div>
              {pharmacyTerritory.length > 8 ? (
                <Link to="/crm" className="inline-block mt-3 text-xs font-medium text-primary hover:underline">
                  View all in CRM →
                </Link>
              ) : null}
            </section>
          ) : (
            <p className="text-sm text-muted-foreground rounded-xl border border-dashed border-border px-4 py-6 text-center">
              {oversightMode ? (
                'No pharmacy customers in CRM yet.'
              ) : (
                <>
                  No pharmacies are assigned to your employee record yet. Once HR sets <strong>assigned SR</strong> on customer
                  records, your territory appears here.
                </>
              )}
            </p>
          )}
        </>
      ) : null}
    </div>
  )
}
