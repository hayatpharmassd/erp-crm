import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage } from '@/lib/utils'
import {
  normalizeEmailForPayrollMatch,
  sortProfilesByEmailMatch,
  useProfilesForPayrollLink,
} from './useProfilesForPayrollLink'
import { useUpdateEmployee } from './useUpdateEmployee'

export function PayrollStaffLinkControls({
  employeeId,
  defaultProfileId,
  matchEmail,
  onSuccess,
}: {
  employeeId: string
  defaultProfileId?: string | null
  matchEmail?: string | null
  onSuccess?: () => void
}) {
  const { data, isLoading } = useProfilesForPayrollLink({ excludeEmployeeId: employeeId })
  const update = useUpdateEmployee()
  const [selected, setSelected] = useState('')
  const appliedDefault = useRef(false)

  const sortedOptions = useMemo(
    () => sortProfilesByEmailMatch(data?.profiles ?? [], matchEmail),
    [data?.profiles, matchEmail],
  )

  useEffect(() => {
    appliedDefault.current = false
    setSelected('')
  }, [employeeId])

  useEffect(() => {
    if (!data || appliedDefault.current) return
    const taken = data.takenProfileIds
    if (defaultProfileId && !taken.has(defaultProfileId)) {
      setSelected(defaultProfileId)
      appliedDefault.current = true
      return
    }
    const m = normalizeEmailForPayrollMatch(matchEmail)
    if (m) {
      const hit = sortedOptions.find(
        (p) => normalizeEmailForPayrollMatch(p.email) === m && !taken.has(p.id),
      )
      if (hit) {
        setSelected(hit.id)
        appliedDefault.current = true
      }
    }
  }, [data, defaultProfileId, matchEmail, sortedOptions])

  const taken = data?.takenProfileIds ?? new Set<string>()

  const submit = () => {
    if (!selected) return
    update.mutate(
      { id: employeeId, profile_id: selected },
      {
        onSuccess: () => {
          onSuccess?.()
        },
      },
    )
  }

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner size="sm" />
        Loading users…
      </div>
    )
  }

  return (
    <div className="rounded-lg border border-border bg-muted/20 px-3 py-3 space-y-2">
      <div className="space-y-1.5">
        <Label htmlFor={`payroll-link-user-${employeeId}`} className="text-xs">
          Link payroll row to app user
        </Label>
        <select
          id={`payroll-link-user-${employeeId}`}
          value={selected}
          onChange={(e) => {
            appliedDefault.current = true
            setSelected(e.target.value)
          }}
          className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">Choose user…</option>
          {sortedOptions.map((p) => {
            const disabled = taken.has(p.id)
            return (
              <option key={p.id} value={p.id} disabled={disabled}>
                {p.full_name} ({p.email}) — {p.app_role.replace(/_/g, ' ')}
                {disabled ? ' · already linked to another employee' : ''}
              </option>
            )
          })}
        </select>
        <p className="text-[11px] text-muted-foreground leading-snug">
          Matching emails are listed first. Users already attached to another payroll row are disabled.
        </p>
      </div>
      <Button type="button" size="sm" onClick={submit} disabled={!selected || update.isPending}>
        {update.isPending ? 'Saving…' : 'Link user'}
      </Button>
      {update.error ? (
        <p className="text-xs text-destructive">{getErrorMessage(update.error)}</p>
      ) : null}
    </div>
  )
}
