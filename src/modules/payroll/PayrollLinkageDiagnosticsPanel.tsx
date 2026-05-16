import { Button } from '@/components/ui/button'
import { Link } from 'react-router-dom'
import Spinner from '@/components/ui/Spinner'
import Badge from '@/components/ui/Badge'
import type { BadgeVariant } from '@/components/ui/Badge'
import { useAuth } from '@/hooks/useAuth'
import { usePayrollLinkageDiagnostics } from './usePayrollLinkageDiagnostics'
import { canManagePayrollStaff } from './payrollStaffAccess'
import { PayrollStaffLinkControls } from './PayrollStaffLinkControls'

function stateLabel(state: string): string {
  switch (state) {
    case 'linked':
      return 'Connected'
    case 'linked_inactive':
      return 'Inactive'
    case 'email_match_unlinked':
      return 'Needs HR link'
    case 'ambiguous_email':
      return 'Duplicate email'
    case 'no_profile_email':
      return 'Missing email'
    case 'no_employee_row':
      return 'No payroll row'
    case 'not_authenticated':
      return 'Signed out'
    default:
      return state
  }
}

function badgeVariant(state: string): BadgeVariant {
  if (state === 'linked') return 'green'
  if (
    state === 'email_match_unlinked' ||
    state === 'ambiguous_email' ||
    state === 'no_profile_email'
  )
    return 'red'
  if (state === 'linked_inactive') return 'amber'
  return 'gray'
}

export function PayrollLinkageDiagnosticsPanel({
  profileId,
  compact,
  showProfileLink,
}: {
  profileId?: string
  compact?: boolean
  showProfileLink?: boolean
}) {
  const { data, isLoading, error, refetch, isFetching } = usePayrollLinkageDiagnostics(profileId)
  const { effectiveRole, profile } = useAuth()
  const staffCanAttachLogin = canManagePayrollStaff(effectiveRole)

  if (!profileId) {
    return <p className="text-sm text-muted-foreground">Sign in to run payroll linkage diagnostics.</p>
  }

  if (isLoading && !data) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner size="sm" />
        Checking payroll connection…
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm space-y-2">
        <p className="text-destructive font-medium">Diagnostics failed</p>
        <p className="text-muted-foreground">{(error as Error).message}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  const s = data?.state ?? 'no_employee_row'
  const ok = s === 'linked'

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={badgeVariant(s)} label={stateLabel(s)} />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 text-xs"
          onClick={() => refetch()}
          disabled={isFetching}
        >
          {isFetching ? 'Checking…' : 'Run check again'}
        </Button>
      </div>

      {data?.full_name &&
      (s === 'linked' || s === 'linked_inactive' || s === 'email_match_unlinked') ? (
        <p className="text-sm">
          Payroll name: <span className="font-medium">{data.full_name}</span>
        </p>
      ) : null}

      {data?.hint ? (
        <p className="text-sm leading-relaxed text-muted-foreground">{data.hint}</p>
      ) : null}

      {staffCanAttachLogin && s === 'email_match_unlinked' && data?.employee_id ? (
        <div className="pt-1">
          <PayrollStaffLinkControls
            employeeId={data.employee_id}
            defaultProfileId={profile?.id}
            matchEmail={profile?.email}
            onSuccess={() => refetch()}
          />
        </div>
      ) : null}

      {s === 'ambiguous_email' && data?.count ? (
        <p className="text-xs text-muted-foreground">
          {data.count} matching rows — HR must distinguish them.
        </p>
      ) : null}

      {!ok ? (
        <div className="flex flex-wrap gap-3 text-sm pt-1">
          <Button type="button" variant="secondary" size="sm" asChild>
            <Link to="/payroll">Open Payroll</Link>
          </Button>
          <Button type="button" variant="secondary" size="sm" asChild>
            <Link to="/hr">HR workspace</Link>
          </Button>
          {!showProfileLink ? (
            <Button type="button" variant="outline" size="sm" asChild>
              <Link to="/profile#payroll-linkage">Profile anchor</Link>
            </Button>
          ) : null}
        </div>
      ) : !compact ? (
        <p className="text-xs text-muted-foreground">
          Territory dashboards read{' '}
          <code className="text-[10px]">employees.profile_id</code> — your linkage is OK.
        </p>
      ) : null}

      <p className="text-[11px] text-muted-foreground border-t border-border/60 pt-3">
        If this shows connected but dashboards are empty, verify HR assigned your employee to clinics / pharmacies in
        CRM (assigned MR / assigned SR).
      </p>
    </div>
  )
}
