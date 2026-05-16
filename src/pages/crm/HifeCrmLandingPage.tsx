import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  MapPin,
  Building2,
  Stethoscope,
  Pill,
  Sunset,
  NotebookPen,
  BarChart3,
  Building,
  LayoutGrid,
  ListTodo,
  Sprout,
  PenLine,
  ChartColumnIncreasing,
  PackageSearch,
  Fuel,
  ClipboardCheck,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import Badge from '@/components/ui/Badge'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import GlowFeed from '../../modules/hife/GlowFeed'
import { useHifeCustomers } from '../../modules/hife/useHifeCustomers'
import { formatGoNoGo } from '../../modules/hife/penetrationDisplay'
import { useAuth } from '@/hooks/useAuth'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { canManagerTransferFacilities } from '@/modules/hife/field/salesManagerAccess'
type Tab = 'pharmacy' | 'clinic'

function statusVariant(status: string): 'green' | 'amber' | 'gray' | 'red' {
  if (status === 'active' || status === 'approved') return 'green'
  if (status === 'prospect' || status === 'research_in_progress') return 'amber'
  if (status === 'churned') return 'red'
  return 'gray'
}

export default function HifeCrmLandingPage() {
  const [tab, setTab] = useState<Tab>('pharmacy')
  const { profile, role, session } = useAuth()
  const effectiveRole = effectiveAppRole(profile, role, session)
  const { data: rows = [], isLoading, error } = useHifeCustomers(tab === 'pharmacy' ? 'pharmacy' : 'clinic')

  return (
    <HifeCrmGate>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">HIFE CRM</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Care Close By — pharmacy fulfillment and clinic/HCP engagement (shared customers ledger).
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-sm">
          <Link
            to="/crm/field-visits"
            className="rounded-lg border border-border bg-card px-3 py-1.5 hover:bg-muted/50 transition-colors"
          >
            Field visits (market research)
          </Link>
          <Link
            to="/crm/ugc"
            className="rounded-lg border border-border bg-card px-3 py-1.5 hover:bg-muted/50 transition-colors"
          >
            Product seeding tracker
          </Link>
          <Link
            to="/crm/products"
            className="rounded-lg border border-border bg-card px-3 py-1.5 hover:bg-muted/50 transition-colors"
          >
            Product registry (LTR)
          </Link>
          <Link
            to="/crm/doctors"
            className="rounded-lg border border-border bg-card px-3 py-1.5 hover:bg-muted/50 transition-colors"
          >
            Doctor CRM
          </Link>
        </div>

        <div className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-gradient-to-br from-zinc-950 via-zinc-900 to-neutral-950 p-5 text-zinc-100 shadow-[0_0_80px_-28px_rgba(250,250,250,0.14)] ring-1 ring-white/[0.05]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_-10%,rgba(250,204,21,0.08),transparent_45%),radial-gradient(circle_at_95%_105%,rgba(56,189,248,0.11),transparent_48%)]" aria-hidden />
          <div className="relative flex flex-col gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-amber-200/85">
                Strategic rhythm
              </p>
              <p className="mt-1 text-sm text-zinc-400 max-w-2xl leading-relaxed">
                Daily rhythm rolls into weekly retrospectives and monthly posture reviews — tuned to Africa/Juba field calendars.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 text-sm">
              <Link
                to="/crm/evening-rollup"
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 hover:bg-white/[0.08] transition-colors inline-flex items-center gap-2 text-white"
              >
                <Sunset className="w-4 h-4 text-amber-300 shrink-0" aria-hidden />
                Evening rollup
              </Link>
              <Link
                to="/crm/friday-review"
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 hover:bg-white/[0.08] transition-colors inline-flex items-center gap-2 text-white"
              >
                <NotebookPen className="w-4 h-4 text-sky-300 shrink-0" aria-hidden />
                Friday review
              </Link>
              <Link
                to="/crm/monthly-strategic"
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 hover:bg-white/[0.08] transition-colors inline-flex items-center gap-2 text-white"
              >
                <BarChart3 className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden />
                Monthly strategic
              </Link>
              {(effectiveRole === 'wholesale_manager' || effectiveRole === 'operations_manager') && (
                <>
                  <Link
                    to="/crm/manager/follow-up-queue"
                    className="rounded-xl border border-rose-500/25 bg-rose-500/[0.08] px-3 py-2 hover:bg-rose-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <ListTodo className="w-4 h-4 text-rose-200 shrink-0" aria-hidden />
                    Manager follow-up queue
                  </Link>
                  <Link
                    to="/crm/manager/seeding-tracker"
                    className="rounded-xl border border-lime-500/25 bg-lime-500/[0.08] px-3 py-2 hover:bg-lime-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <Sprout className="w-4 h-4 text-lime-200 shrink-0" aria-hidden />
                    Seeding agreements
                  </Link>
                  <Link
                    to="/crm/manager/weekly-summary"
                    className="rounded-xl border border-violet-500/25 bg-violet-500/[0.08] px-3 py-2 hover:bg-violet-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <PenLine className="w-4 h-4 text-violet-200 shrink-0" aria-hidden />
                    Weekly summary & market intel
                  </Link>
                </>
              )}
              {(effectiveRole === 'admin' || effectiveRole === 'ceo') && (
                <>
                  <Link
                    to="/crm/admin/facilities"
                    className="rounded-xl border border-violet-400/25 bg-violet-500/[0.08] px-3 py-2 hover:bg-violet-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <Building className="w-4 h-4 text-violet-200 shrink-0" aria-hidden />
                    Facility graph
                  </Link>
                  <Link
                    to="/crm/admin/rep-assignments"
                    className="rounded-xl border border-cyan-500/25 bg-cyan-500/[0.07] px-3 py-2 hover:bg-cyan-500/[0.12] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <LayoutGrid className="w-4 h-4 text-cyan-200 shrink-0" aria-hidden />
                    Rep assignments
                  </Link>
                </>
              )}
              {canManagerTransferFacilities(effectiveRole) && (
                <>
                  <Link
                    to="/crm/manager/territory-efficiency"
                    className="rounded-xl border border-sky-500/25 bg-sky-500/[0.08] px-3 py-2 hover:bg-sky-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <ChartColumnIncreasing className="w-4 h-4 text-sky-200 shrink-0" aria-hidden />
                    Territory efficiency
                  </Link>
                  <Link
                    to="/crm/manager/fleet-asset-vault"
                    className="rounded-xl border border-amber-500/25 bg-amber-500/[0.08] px-3 py-2 hover:bg-amber-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <PackageSearch className="w-4 h-4 text-amber-200 shrink-0" aria-hidden />
                    Fleet asset vault
                  </Link>
                  <Link
                    to="/crm/manager/fuel-management"
                    className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.08] px-3 py-2 hover:bg-emerald-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <Fuel className="w-4 h-4 text-emerald-200 shrink-0" aria-hidden />
                    Fuel management
                  </Link>
                  <Link
                    to="/crm/manager/fleet-compliance"
                    className="rounded-xl border border-fuchsia-500/25 bg-fuchsia-500/[0.08] px-3 py-2 hover:bg-fuchsia-500/[0.14] transition-colors inline-flex items-center gap-2 text-white"
                  >
                    <ClipboardCheck className="w-4 h-4 text-fuchsia-200 shrink-0" aria-hidden />
                    Fleet & compliance
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Link
            to="/crm/smart-visits/pharmacy"
            className="group relative overflow-hidden rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950 to-zinc-950 p-5 text-white shadow-[0_0_48px_-16px_rgba(52,211,153,0.55)] transition-transform hover:-translate-y-0.5"
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(251,191,36,0.12),transparent_45%)] pointer-events-none" />
            <div className="relative flex items-start gap-4">
              <div className="rounded-xl bg-white/10 p-3 ring-1 ring-white/15">
                <Pill className="w-7 h-7 text-emerald-300" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-300/90">
                  Smart flow · 6 screens
                </p>
                <p className="mt-1 text-lg font-semibold tracking-tight">Pharmacy visit</p>
                <p className="mt-2 text-xs text-white/70 leading-relaxed">
                  Stock audit, expiry risk, competitor check, commitments — unlocks detailing for 8 hours.
                </p>
              </div>
            </div>
          </Link>
          <Link
            to="/crm/smart-visits/doctor"
            className="group relative overflow-hidden rounded-2xl border border-indigo-500/35 bg-gradient-to-br from-indigo-950 to-zinc-950 p-5 text-white shadow-[0_0_48px_-16px_rgba(129,140,248,0.5)] transition-transform hover:-translate-y-0.5"
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,rgba(52,211,153,0.1),transparent_50%)] pointer-events-none" />
            <div className="relative flex items-start gap-4">
              <div className="rounded-xl bg-white/10 p-3 ring-1 ring-white/15">
                <Stethoscope className="w-7 h-7 text-indigo-200" aria-hidden />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-indigo-200/90">
                  Pharmacy-first · 8 screens
                </p>
                <p className="mt-1 text-lg font-semibold tracking-tight">Doctor visit</p>
                <p className="mt-2 text-xs text-white/70 leading-relaxed">
                  Blocked until a pharmacy audit lands within the facility&apos;s 8-hour validity window.
                </p>
              </div>
            </div>
          </Link>
        </div>

        <GlowFeed />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-card p-4 flex items-start gap-3">
            <Building2 className="w-8 h-8 text-primary shrink-0" />
            <div>
              <p className="text-sm font-medium">Pharmacies</p>
              <p className="text-xs text-muted-foreground">
                SR blind fulfillment — name, GPS, and stock tasks only.
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-4 flex items-start gap-3">
            <Stethoscope className="w-8 h-8 text-primary shrink-0" />
            <div>
              <p className="text-sm font-medium">Clinics / HCP</p>
              <p className="text-xs text-muted-foreground">
                MR demand generation — detailing strategy; psychographics hidden from field.
              </p>
            </div>
          </div>
        </div>

        <div className="flex border-b border-border gap-0">
          {(['pharmacy', 'clinic'] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                'px-4 py-2 text-sm font-medium border-b-2 -mb-px capitalize',
                tab === t
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t === 'pharmacy' ? 'Pharmacies' : 'Clinics / HCP'}
            </button>
          ))}
        </div>

        {error && (
          <p className="text-sm text-destructive rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            {(error as Error).message.includes('column')
              ? 'HIFE CRM database columns are not applied yet. Run supabase db push for migrations 20260526300000 and 20260526310000.'
              : (error as Error).message}
          </p>
        )}

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            message={
              tab === 'pharmacy'
                ? 'No pharmacy profiles yet. Add customers with type pharmacy in the database.'
                : 'No clinic/HCP profiles yet. Add customers with type clinic.'
            }
          />
        ) : (
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <ul className="divide-y divide-border">
              {rows.map((row) => {
                const href =
                  row.customer_type === 'pharmacy'
                    ? `/crm/pharmacies/${row.id}`
                    : `/crm/clinics/${row.id}`
                return (
                  <li key={row.id}>
                    <Link
                      to={href}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{row.name}</p>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <MapPin className="w-3 h-3 shrink-0" />
                          {[row.territory_zone, row.city].filter(Boolean).join(' · ') || 'No territory'}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <Badge label={row.crm_status.replace(/_/g, ' ')} variant={statusVariant(row.crm_status)} />
                        {row.penetration_go_no_go && (
                          <span className="text-[10px] text-muted-foreground">
                            {formatGoNoGo(row.penetration_go_no_go)}
                          </span>
                        )}
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </HifeCrmGate>
  )
}
