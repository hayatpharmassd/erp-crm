import { Link } from 'react-router-dom'
import { ArrowRight, Briefcase, UserCircle2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PayrollLinkageDiagnosticsPanel } from '../../../modules/payroll/PayrollLinkageDiagnosticsPanel'

export function RepHero({
  eyebrow,
  title,
  subtitle,
  gradientFrom,
  gradientTo,
  badge,
}: {
  eyebrow: string
  title: string
  subtitle: string
  gradientFrom: string
  gradientTo: string
  badge?: string
}) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-2xl border border-border/80 p-6 sm:p-8 text-white shadow-lg',
        `bg-gradient-to-br ${gradientFrom} ${gradientTo}`,
      )}
    >
      <div className="absolute -right-16 -top-16 h-48 w-48 rounded-full bg-white/10 blur-3xl" aria-hidden />
      <div className="absolute -bottom-20 -left-12 h-40 w-40 rounded-full bg-black/10 blur-2xl" aria-hidden />
      <div className="relative flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/75">{eyebrow}</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mt-2 max-w-xl text-sm text-white/85 leading-relaxed">{subtitle}</p>
        </div>
        {badge ? (
          <span className="mt-3 sm:mt-0 shrink-0 inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm border border-white/20">
            {badge}
          </span>
        ) : null}
      </div>
    </div>
  )
}

export function InactivePayrollEmployeeCallout({ fullName }: { fullName: string }) {
  return (
    <Card className="border-red-500/30 bg-gradient-to-br from-red-50/80 to-card">
      <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-2">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-500/15 text-red-700">
          <Briefcase className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <CardTitle className="text-base">Payroll record inactive</CardTitle>
          <CardDescription className="text-sm mt-1">
            <strong className="text-foreground">{fullName}</strong> is linked but marked inactive. CRM territory and
            dashboards stay empty until HR re-activates your employee row in Payroll.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-0 flex flex-wrap gap-3">
        <Link
          to="/profile#payroll-linkage"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          Payroll linkage check
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <Link
          to="/payroll"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          Open Payroll
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </CardContent>
    </Card>
  )
}

export function SetupEmployeeCallout({
  roleLabel,
  profileId,
}: {
  roleLabel: string
  profileId?: string
}) {
  return (
    <Card className="border-amber-500/35 bg-gradient-to-br from-amber-50/90 to-card">
      <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-2">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700">
          <Briefcase className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0">
          <CardTitle className="text-base">Link your payroll profile</CardTitle>
          <CardDescription className="text-sm mt-1">
            Your {roleLabel} dashboard uses the HR <strong className="text-foreground">employee</strong> record linked to this
            login (<code className="text-xs">employees.profile_id</code>). Ask HR / admin to attach your employee row so pharmacy
            and clinic assignments appear.
          </CardDescription>
          <p className="text-xs text-muted-foreground mt-2">
            Org <strong className="text-foreground">Admin</strong> and <strong className="text-foreground">CEO</strong> roles
            always have full navigation plus org-wide CRM pulse on their dashboard — no payroll profile required for oversight.
          </p>
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-4">
        <div className="rounded-lg border border-border bg-card/80 px-3 py-3">
          <p className="text-xs font-semibold text-foreground mb-2">Linkage diagnostics</p>
          <p className="text-[11px] text-muted-foreground mb-3">
            The Profile page alone cannot attach payroll — HR sets the link in Payroll. This check explains whether your
            account matches an employee row (by profile ID or email) and whether the row is inactive.
          </p>
          <PayrollLinkageDiagnosticsPanel profileId={profileId} compact showProfileLink={false} />
        </div>
        <Link
          to="/profile#payroll-linkage"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
        >
          <UserCircle2 className="w-4 h-4 shrink-0" />
          Profile · device settings · full diagnostic
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </CardContent>
    </Card>
  )
}

export function QuickAction({
  to,
  title,
  description,
  emphasized,
}: {
  to: string
  title: string
  description: string
  emphasized?: boolean
}) {
  return (
    <Link
      to={to}
      className={cn(
        'group flex flex-col rounded-xl border p-4 transition-all',
        emphasized
          ? 'border-primary/40 bg-primary/5 hover:bg-primary/10 hover:border-primary/55 shadow-sm'
          : 'border-border bg-card hover:bg-muted/50 hover:border-border/80',
      )}
    >
      <span className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors">{title}</span>
      <span className="mt-1 text-xs text-muted-foreground leading-relaxed">{description}</span>
      <span className="mt-2 text-[11px] font-medium text-primary inline-flex items-center gap-1">
        Open
        <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  )
}
