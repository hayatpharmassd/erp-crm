import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import Spinner from '../../components/ui/Spinner'
import {
  DOMAIN_GROUPS,
  type LeafModuleKey,
} from './moduleConfig'
import {
  useSystemSettingsForm,
  isDomainMasterOn,
  domainChildSummary,
} from './useSystemSettingsForm'
import BusinessModeSwitcher from '../industry/components/BusinessModeSwitcher'

interface Props {
  compact?: boolean
  showExpenseThreshold?: boolean
  showUserManagementLink?: boolean
  className?: string
}

export default function ModuleTogglesPanel({
  compact = false,
  showExpenseThreshold = true,
  showUserManagementLink = false,
  className,
}: Props) {
  const {
    draft,
    industryType,
    setBusinessMode,
    companyName,
    setCompanyName,
    expenseThreshold,
    setExpenseThreshold,
    toggleModule,
    toggleDomain,
    setGroupEnabled,
    save,
    isLoading,
    isSaving,
    error,
  } = useSystemSettingsForm()

  const visibleDomains = DOMAIN_GROUPS.filter(
    (d) => d.domainKey !== 'pharma' || industryType === 'PHARMA',
  )

  if (isLoading) {
    return (
      <div className={cn('flex justify-center py-8', className)}>
        <Spinner size="md" />
      </div>
    )
  }

  return (
    <div className={cn('space-y-6', className)}>
      {!compact && (
        <p className="text-sm text-muted-foreground">
          Turn product domains and individual modules on or off for your organization.
          Disabled areas are hidden from the sidebar for all users (role permissions still apply).
        </p>
      )}

      <div className={cn('space-y-4', compact && 'space-y-3')}>
        <div className="space-y-1.5">
          <Label>Company name</Label>
          <Input
            type="text"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="e.g. Hayat Pharma"
            className={compact ? 'h-9' : undefined}
          />
        </div>

        {showExpenseThreshold && (
          <div className="space-y-1.5">
            <Label>Expense auto-approval threshold (USD)</Label>
            <Input
              type="number"
              min={0}
              step="0.01"
              value={expenseThreshold}
              onChange={(e) => setExpenseThreshold(e.target.value)}
              className={cn('max-w-[200px]', compact && 'h-9')}
            />
            <p className="text-xs text-muted-foreground">
              Direct expenses at or below this amount can post without admin approval (claims always require approval).
            </p>
          </div>
        )}
      </div>

      <BusinessModeSwitcher
        value={industryType}
        onChange={setBusinessMode}
        compact={compact}
        disabled={isSaving}
      />

      <div className="space-y-4">
        {visibleDomains.map((domain) => {
          const leafKeys = domain.modules.map((m) => m.key)
          const domainOn = isDomainMasterOn(draft, domain.domainKey)
          const { on, total } = domainChildSummary(draft, domain.domainKey)

          return (
            <section
              key={domain.id}
              className={cn(
                'rounded-xl border border-border bg-card overflow-hidden',
                compact && 'text-sm',
                !domainOn && 'opacity-90',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-3">
                    <Switch
                      checked={domainOn}
                      onCheckedChange={(checked) => toggleDomain(domain.domainKey, checked)}
                      aria-label={`${domain.title} domain`}
                    />
                    <div>
                      <h3 className="font-semibold text-foreground">{domain.title}</h3>
                      {!compact && domain.description && (
                        <p className="text-xs text-muted-foreground mt-0.5 max-w-lg">{domain.description}</p>
                      )}
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1.5 ml-11">
                    {domainOn ? `${on} of ${total} modules on` : 'Domain off — all modules hidden'}
                  </p>
                </div>
                <div className="flex gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={!domainOn}
                    onClick={() => setGroupEnabled([domain.domainKey, ...leafKeys], true)}
                  >
                    Enable all
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-muted-foreground"
                    onClick={() => setGroupEnabled([domain.domainKey, ...leafKeys], false)}
                  >
                    Disable all
                  </Button>
                </div>
              </div>

              <div className="divide-y divide-border">
                {domain.modules.map(({ key, label, description }) => {
                  const enabled = domainOn && draft[key as LeafModuleKey] !== false
                  return (
                    <div
                      key={key}
                      className={cn(
                        'flex items-center justify-between gap-3 px-4',
                        compact ? 'py-2.5' : 'py-3',
                        !domainOn && 'pointer-events-none opacity-50',
                      )}
                    >
                      <div className="min-w-0 pl-7">
                        <p className="font-medium text-sm">{label}</p>
                        {!compact && (
                          <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
                        )}
                      </div>
                      <Switch
                        checked={enabled}
                        disabled={!domainOn}
                        onCheckedChange={(checked) => toggleModule(key, checked)}
                        aria-label={`${label} ${enabled ? 'enabled' : 'disabled'}`}
                      />
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={isSaving} size={compact ? 'sm' : 'default'}>
          {isSaving ? 'Saving…' : 'Save changes'}
        </Button>
        {error && (
          <span className="text-sm text-destructive">{String(error)}</span>
        )}
        {showUserManagementLink && (
          <Link to="/admin/users" className="text-sm text-primary hover:underline ml-auto">
            Per-user module access →
          </Link>
        )}
      </div>
    </div>
  )
}
