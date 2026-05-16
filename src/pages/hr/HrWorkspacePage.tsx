import { Link, Navigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  BadgeCheck,
  Briefcase,
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useSettingsStore } from '../../store/useSettingsStore'
import { isOrgModuleEnabled } from '../../modules/admin/moduleConfig'
import StatCard from '@/components/ui/StatCard'
import Spinner from '@/components/ui/Spinner'
import { QuickAction } from '../dashboard/commercial/repDashboardUi'
import { useHrWorkspacePulse } from '../../modules/hr/useHrWorkspacePulse'
import { useUnlinkedStaffPreview } from '../../modules/hr/useUnlinkedStaffPreview'
import LinkEmployeeProfileModal from '../../modules/payroll/LinkEmployeeProfileModal'
import type { Employee } from '../../modules/payroll/useEmployees'

import {
  canManageEmployeeSavings,
} from '../../modules/payroll/employeeSavingsAccess'
import { canManagePayrollStaff } from '../../modules/payroll/payrollStaffAccess'
import { useHrComplianceAlerts } from '../../modules/hr/useHrComplianceAlerts'
import type { Enums } from '../../types/database'
import { supabase } from '../../lib/supabase'
import { usePayrollEmployeeRow } from '../../modules/hr/leave/usePayrollEmployeeRow'
import AdvanceRequestPanel from '../../modules/hr/wellness/AdvanceRequestPanel'
import OnboardingDeliverablesUploadPanel from '../../modules/hr/onboarding/OnboardingDeliverablesUploadPanel'
import OnboardingTrainingVideoProgress from '../../modules/hr/onboarding/OnboardingTrainingVideoProgress'
import GlowFeed from '../../modules/hife/GlowFeed'

const VAULT_TYPE_LABEL: Record<Enums<'document_vault_type'>, string> = {
  license: 'License',
  id: 'ID',
  cert: 'Cert',
  territory_map: 'Territory map',
  product_quiz: 'Product quiz',
}

function canAccessHrWorkspace(role: string | null | undefined) {
  return role === 'hr_admin' || role === 'admin' || role === 'ceo'
}

const COMMERCIAL_PHASE_COPY: Record<number, string> = {
  1: 'Phase 1 · Days 1–30 — foundation & field readiness',
  2: 'Phase 2 · Days 31–60 — territory control & execution',
  3: 'Phase 3 · Days 61–90 — leadership & ownership',
}

/** HR module home: payroll linkage, staffing pulse, shortcuts into finance & CRM. */
export default function HrWorkspacePage() {
  const { profile, effectiveRole, can } = useAuth()
  const modulesEnabled = useSettingsStore((s) => s.modulesEnabled)
  const payrollLive = isOrgModuleEnabled(modulesEnabled, 'payroll')
  const hrDomainLive = isOrgModuleEnabled(modulesEnabled, 'hr')

  const allowed = canAccessHrWorkspace(effectiveRole)
  const { data: pulse, isLoading: pulseLoad, error: pulseErr } = useHrWorkspacePulse(allowed && payrollLive)
  const { data: unlinked = [], isLoading: unlinkedLoad } = useUnlinkedStaffPreview(allowed && payrollLive)
  const showSavingsShortcut = canManageEmployeeSavings(effectiveRole)
  const showPayrollOps = canManagePayrollStaff(effectiveRole)
  const showAdvancesShortcut = can('accounting_assistant')
  const [linkTarget, setLinkTarget] = useState<
    Pick<Employee, 'id' | 'full_name' | 'email' | 'profile_id'> | null
  >(null)

  const { data: complianceAlerts = [], isLoading: complianceLoad } = useHrComplianceAlerts(allowed && payrollLive)
  const expiringEmployeeIds = useMemo(() => new Set(complianceAlerts.map((a) => a.employee_id)), [complianceAlerts])
  const complianceUniqueCount = expiringEmployeeIds.size

  const { data: linkedEmp } = usePayrollEmployeeRow(profile?.id)

  const phaseQ = useQuery({
    queryKey: ['commercial_onboarding_phase', linkedEmp?.id ?? ''],
    enabled:
      !!linkedEmp?.id &&
      !!linkedEmp.commercial_onboarding_start_date &&
      !linkedEmp.commercial_onboarding_completed_at,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('commercial_onboarding_phase_for_employee', {
        p_employee_id: linkedEmp!.id,
      })
      if (error) throw error
      return data as number | null
    },
  })

  if (!allowed) {
    return <Navigate to="/" replace />
  }

  if (!hrDomainLive || !payrollLive) {
    return (
      <div className="max-w-2xl space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Human resources</h1>
        <p className="text-sm text-muted-foreground rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          The HR domain or Payroll module is turned off for this organization. Ask an administrator to enable{' '}
          <strong className="text-foreground">HR</strong> and <strong className="text-foreground">Payroll</strong> under{' '}
          system modules.
        </p>
      </div>
    )
  }

  const run = pulse?.latestPayrollRun

  return (
    <div className="space-y-8 max-w-6xl">
      <div
        className="relative overflow-hidden rounded-2xl border border-border/80 bg-gradient-to-br from-sky-700 to-indigo-900 p-6 sm:p-8 text-white shadow-lg"
      >
        <div className="absolute -right-14 -top-14 h-40 w-40 rounded-full bg-white/10 blur-3xl" aria-hidden />
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/70">Human resources</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight">
          Hi, {profile?.full_name?.split(' ')[0] ?? 'there'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-white/85 leading-relaxed">
          Payroll, savings, advances, expense claims oversight, and staff-to-login linkage — connected to CRM for field
          territory assignment when you link <code className="rounded bg-black/20 px-1 text-xs">employees.profile_id</code>
          to an active user.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm border border-white/20">
            <Briefcase className="w-3.5 h-3.5" aria-hidden />
            HR workspace
          </span>
        </div>
      </div>

      {linkedEmp?.commercial_onboarding_start_date &&
      !linkedEmp.commercial_onboarding_completed_at ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-50/70 via-card to-sky-50/35 dark:from-emerald-950/25 dark:to-card px-5 py-4 shadow-sm flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-800 dark:text-emerald-200">
                90-day commercial onboarding
              </p>
              {phaseQ.isLoading ? (
                <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                  <Spinner size="sm" /> Syncing phase…
                </div>
              ) : phaseQ.data != null && phaseQ.data >= 1 && phaseQ.data <= 3 ? (
                <p className="mt-1 text-sm font-medium text-foreground">{COMMERCIAL_PHASE_COPY[phaseQ.data]}</p>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">
                  Phase tracking active — align daily pharmacy + doctor discipline with the Perfect Day cadence.
                </p>
              )}
            </div>
            <Link
              to="/crm/smart-visits/pharmacy"
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
            >
              Open CRM smart visits →
            </Link>
          </div>
          {linkedEmp?.id ? <OnboardingTrainingVideoProgress employeeId={linkedEmp.id} /> : null}
          <OnboardingDeliverablesUploadPanel profileId={profile?.id} />
        </div>
      ) : null}

      {pulseErr ? (
        <p className="text-sm text-destructive rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
          {(pulseErr as Error).message}
        </p>
      ) : null}

      {pulseLoad ? (
        <div className="flex justify-center py-12">
          <Spinner size="md" />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <StatCard
            label="Active staff"
            value={String(pulse?.activeStaff ?? 0)}
            sub="On payroll register"
            className="border-sky-500/20 bg-gradient-to-br from-sky-50/50 to-card dark:from-sky-950/25"
          />
          <StatCard
            label="Inactive"
            value={String(pulse?.inactiveStaff ?? 0)}
            sub="Archived / deactivated"
          />
          <StatCard
            label="No app login"
            value={String(pulse?.unlinkedLogins ?? 0)}
            sub="Active staff missing profile link"
            className={
              (pulse?.unlinkedLogins ?? 0) > 0
                ? 'border-amber-500/25 bg-amber-50/40 dark:bg-amber-950/20'
                : undefined
            }
          />
          <StatCard
            label="Claims in review"
            value={String(pulse?.pendingClaims ?? 0)}
            sub="Expense claims awaiting finance"
            className={
              (pulse?.pendingClaims ?? 0) > 0
                ? 'border-primary/30 bg-primary/5'
                : undefined
            }
          />
          <StatCard
            label="Compliance watch"
            value={complianceLoad ? '…' : String(complianceUniqueCount)}
            sub="Staff with vault items expiring ≤30d"
            className={
              complianceUniqueCount > 0
                ? 'border-rose-500/40 bg-rose-50/45 dark:bg-rose-950/25 shadow-[0_0_32px_-8px_rgba(251,113,133,0.55)] ring-2 ring-rose-400/30'
                : undefined
            }
          />
          <StatCard
            label="Latest payroll"
            value={run?.month_label?.trim() || '—'}
            sub={
              run
                ? `${run.status}${run.created_at ? ` · ${run.created_at.slice(0, 10)}` : ''}`
                : 'No runs yet'
            }
          />
        </div>
      )}

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-teal-500/25 bg-card p-5 sm:p-6 shadow-[0_0_40px_-16px_rgba(45,212,191,0.35)] space-y-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
              Ownership · Financial wellness
            </p>
            <h2 className="text-lg font-semibold tracking-tight mt-1">Earned wage access</h2>
            <p className="text-xs text-muted-foreground mt-2 leading-relaxed">
              Liquidity discipline reinforces the consistency mindset from the Commercial Excellence playbook — earned
              access keeps “my territory is my business unit” grounded in payroll integrity.
            </p>
          </div>
          <AdvanceRequestPanel profileId={profile?.id} />
          <Link to="/profile" className="text-xs font-medium text-primary hover:underline inline-block">
            Profile · payroll context →
          </Link>
        </div>
        <GlowFeed variant="hr" />
      </section>

      {showPayrollOps ? (
        <section className="rounded-2xl border border-sky-500/20 bg-card p-4 flex flex-wrap gap-2 items-center">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground w-full mb-1">
            HR financial desk
          </p>
          <Link
            to="/payroll/advance-requests"
            className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted/60 transition-colors"
          >
            EWA approvals
          </Link>
          <Link
            to="/payroll/onboarding-review"
            className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted/60 transition-colors"
          >
            Onboarding deliverables
          </Link>
          <Link
            to="/payroll/rep-readiness"
            className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted/60 transition-colors"
          >
            Rep readiness
          </Link>
          <Link
            to="/hr/governance-contracts"
            className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted/60 transition-colors"
          >
            HR contracts (SS/KE)
          </Link>
          <Link
            to="/fleet/admin"
            className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted/60 transition-colors"
          >
            Fleet registry
          </Link>
        </section>
      ) : null}

      {complianceAlerts.length > 0 ? (
        <section className="rounded-2xl border border-rose-500/35 bg-gradient-to-br from-rose-50/50 via-card to-amber-50/30 dark:from-rose-950/20 dark:to-card p-4 sm:p-5 shadow-[0_0_40px_-12px_rgba(251,113,133,0.45)] ring-2 ring-amber-400/25">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold tracking-tight">Licence &amp; ID compliance vault</h2>
            <span className="text-[11px] font-medium text-rose-900 dark:text-rose-100 bg-rose-500/15 ring-1 ring-rose-500/35 rounded-full px-2.5 py-0.5">
              {complianceAlerts.length} document{complianceAlerts.length === 1 ? '' : 's'} need attention
            </span>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            {complianceAlerts.map((a) => (
              <li
                key={a.id}
                className={cn(
                  'rounded-xl border border-border bg-card/80 px-3 py-2.5',
                  a.daysUntil < 0
                    ? 'shadow-[0_0_20px_-4px_rgba(244,63,94,0.65)] ring-1 ring-rose-500/50'
                    : 'shadow-[0_0_18px_-6px_rgba(251,191,36,0.65)] ring-1 ring-amber-400/40',
                )}
              >
                <p className="font-medium truncate">{a.employee_full_name ?? 'Staff'}</p>
                <p className="text-xs text-muted-foreground">
                  {VAULT_TYPE_LABEL[a.document_type]} · expires {a.expiry_date}
                  {a.daysUntil < 0 ? (
                    <span className="ml-1 text-destructive font-medium">(overdue)</span>
                  ) : (
                    <span className="ml-1 tabular-nums">({a.daysUntil}d)</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground mt-3">
            Upload and maintain documents in Payroll (HR) — this board scans expiries within 30 days and recently lapsed IDs.
          </p>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <section className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="border-b border-border px-4 py-3 bg-muted/25 flex items-center gap-2">
            <BadgeCheck className="w-4 h-4 text-primary shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight">Staff needing login linkage</h2>
            {unlinkedLoad ? <Spinner size="sm" /> : null}
          </div>
          {unlinked.length === 0 ? (
            <p className="text-sm text-muted-foreground px-4 py-8 text-center">
              All active employees have a linked profile, or your register is empty. Use{' '}
              <Link to="/payroll" className="text-primary font-medium hover:underline">
                Payroll → Staff
              </Link>{' '}
              to edit an employee and set <strong>Profile</strong>.
            </p>
          ) : (
            <ul className="divide-y divide-border max-h-[280px] overflow-y-auto text-sm">
              {unlinked.map((u) => (
                <li
                  key={u.id}
                  className={cn(
                    'px-4 py-3 flex flex-wrap items-center justify-between gap-2 transition-shadow',
                    expiringEmployeeIds.has(u.id) &&
                      'bg-rose-500/10 shadow-[inset_0_0_0_1px_rgba(251,113,133,0.45)] shadow-[0_0_28px_-6px_rgba(251,191,36,0.75)] ring-2 ring-amber-400/50',
                  )}
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{u.full_name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      {u.position || '—'}
                      {u.email ? ` · ${u.email}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 shrink-0 justify-end">
                    {showPayrollOps ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLinkTarget({
                            id: u.id,
                            full_name: u.full_name,
                            email: u.email,
                            profile_id: null,
                          })
                        }
                        className="text-xs font-medium text-primary hover:underline"
                      >
                        Link login
                      </button>
                    ) : null}
                    <Link to="/payroll" className="text-xs font-medium text-muted-foreground hover:underline">
                      Open payroll
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-3">
          <h3 className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground px-0.5">
            Connected modules
          </h3>
          <div className="grid gap-2">
            <QuickAction
              to="/payroll"
              title="Payroll & staff"
              description="Roster, import, runs, payslips, and profile linkage for app access."
              emphasized
            />
            {showPayrollOps ? (
              <QuickAction
                to="/hr/leave-calendar"
                title="Organization leave calendar"
                description="Approve time off, debit leave balances, and see who else is away in each department."
              />
            ) : null}
            {showSavingsShortcut ? (
              <QuickAction
                to="/payroll"
                title="Staff savings"
                description="Open Payroll and use the Staff savings tab (ledger-funded deposits)."
              />
            ) : null}
            {showAdvancesShortcut ? (
              <QuickAction
                to="/payroll"
                title="Salary advances"
                description="AA / finance tab inside Payroll — cash advances before run."
              />
            ) : null}
            <QuickAction
              to="/expenses"
              title="Expense claims"
              description="Pending staff claims and reimbursements (read + finance workflow)."
            />
            <QuickAction
              to="/crm"
              title="HIFE CRM"
              description="After linking logins, MR/SR dashboards use employee rows for territory."
            />
          </div>
        </div>
      </div>

      {linkTarget ? (
        <LinkEmployeeProfileModal employee={linkTarget} onClose={() => setLinkTarget(null)} />
      ) : null}

      <section className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-4 text-xs text-muted-foreground leading-relaxed">
        <p className="font-medium text-foreground text-sm mb-1">How HR ties into the rest of the app</p>
        <ul className="list-disc pl-4 space-y-1">
          <li>
            <strong className="text-foreground">Payroll</strong> is the system of record for staff; HR admins manage the
            roster when the payroll module is on.
          </li>
          <li>
            <strong className="text-foreground">CRM</strong> marketing and sales dashboards resolve{' '}
            <code className="text-[11px]">employees.profile_id</code> for territory — link each field rep in Payroll.
          </li>
          <li>
            <strong className="text-foreground">Expenses</strong> — pending claim counts above; detailed approval remains
            with finance (accountant / admin / CEO).
          </li>
          {showPayrollOps ? null : (
            <li>
              Your role can view this hub; ask an <strong className="text-foreground">HR admin</strong> or{' '}
              <strong className="text-foreground">administrator</strong> to run payroll cycles.
            </li>
          )}
        </ul>
      </section>
    </div>
  )
}
