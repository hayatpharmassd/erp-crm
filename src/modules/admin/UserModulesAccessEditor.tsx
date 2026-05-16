import { useMemo } from 'react'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { useSettingsStore } from '../../store/useSettingsStore'
import { isOrgModuleEnabled } from './moduleConfig'
import { DOMAIN_GROUPS, moduleLabel, type LeafModuleKey } from './moduleConfig'
import {
  mergeUserModulesDraft,
  serializeUserModulesAccess,
  parseUserModulesAccess,
  isUserModulesRestricted,
} from './userModuleAccess'
import type { Json } from '../../types/database'

interface Props {
  value: Json | null | undefined
  onChange: (next: Json | null) => void
  disabled?: boolean
  className?: string
}

export default function UserModulesAccessEditor({ value, onChange, disabled, className }: Props) {
  const orgModules = useSettingsStore((s) => s.modulesEnabled)
  const access = useMemo(() => parseUserModulesAccess(value), [value])
  const restricted = isUserModulesRestricted(access)
  const draft = useMemo(() => mergeUserModulesDraft(access), [access])

  function setRestricted(next: boolean) {
    if (!next) {
      onChange(null)
      return
    }
    const initial: Record<string, boolean> = {}
    for (const domain of DOMAIN_GROUPS) {
      for (const { key } of domain.modules) {
        initial[key] = isOrgModuleEnabled(orgModules, key)
      }
    }
    onChange(serializeUserModulesAccess(true, initial))
  }

  function toggleModule(key: LeafModuleKey, enabled: boolean) {
    const next = { ...draft, [key]: enabled }
    onChange(serializeUserModulesAccess(true, next))
  }

  function setGroupEnabled(keys: LeafModuleKey[], enabled: boolean) {
    const next = { ...draft }
    for (const key of keys) {
      if (!isOrgModuleEnabled(orgModules, key)) continue
      next[key] = enabled
    }
    onChange(serializeUserModulesAccess(true, next))
  }

  return (
    <div className={cn('space-y-3', className)}>
      <label className="flex items-start gap-2 text-sm cursor-pointer">
        <Switch
          checked={restricted}
          onCheckedChange={setRestricted}
          disabled={disabled}
          className="mt-0.5"
        />
        <span>
          <span className="font-medium text-foreground">Limit module access</span>
          <span className="block text-xs text-muted-foreground font-normal mt-0.5">
            When off, this user can use any module allowed by their role and organization settings.
            When on, only checked modules below are available (grouped by ERP, Accounting, HR, CRM).
          </span>
        </span>
      </label>

      {restricted && (
        <div className="space-y-3 pl-1 border-l-2 border-border ml-1">
          {DOMAIN_GROUPS.map((domain) => {
            const keys = domain.modules.map((m) => m.key)
            const orgEnabledKeys = keys.filter((k) => isOrgModuleEnabled(orgModules, k))
            if (orgEnabledKeys.length === 0) return null

            return (
              <div key={domain.id} className="rounded-lg border border-border bg-muted/20 overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-muted/40">
                  <span className="text-xs font-semibold text-foreground">{domain.title}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={disabled}
                      className="text-[10px] text-primary hover:underline disabled:opacity-50"
                      onClick={() => setGroupEnabled(orgEnabledKeys, true)}
                    >
                      All
                    </button>
                    <span className="text-muted-foreground">·</span>
                    <button
                      type="button"
                      disabled={disabled}
                      className="text-[10px] text-muted-foreground hover:underline disabled:opacity-50"
                      onClick={() => setGroupEnabled(orgEnabledKeys, false)}
                    >
                      None
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-border/60">
                  {domain.modules.map(({ key, label }) => {
                    const orgOn = isOrgModuleEnabled(orgModules, key)
                    const checked = draft[key] === true
                    return (
                      <div
                        key={key}
                        className={cn(
                          'flex items-center justify-between gap-2 px-3 py-2',
                          !orgOn && 'opacity-50',
                        )}
                      >
                        <span className="text-xs">
                          {label}
                          {!orgOn && (
                            <span className="text-muted-foreground"> (off org-wide)</span>
                          )}
                        </span>
                        <Switch
                          checked={checked && orgOn}
                          disabled={disabled || !orgOn}
                          onCheckedChange={(v) => toggleModule(key, v)}
                          aria-label={moduleLabel(key)}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
