import { useEffect, useMemo, useState } from 'react'
import Modal from '../../components/ui/Modal'
import { getErrorMessage } from '@/lib/utils'
import { useProfilesForPayrollLink, sortProfilesByEmailMatch } from './useProfilesForPayrollLink'
import { useUpdateEmployee } from './useUpdateEmployee'
import type { Employee } from './useEmployees'

type LinkEmployeeSubset = Pick<Employee, 'id' | 'full_name' | 'email' | 'profile_id'>

export default function LinkEmployeeProfileModal({
  employee,
  onClose,
}: {
  employee: LinkEmployeeSubset
  onClose: () => void
}) {
  const { data, isLoading } = useProfilesForPayrollLink({ excludeEmployeeId: employee.id })
  const update = useUpdateEmployee()
  const [selected, setSelected] = useState(employee.profile_id ?? '')

  useEffect(() => {
    setSelected(employee.profile_id ?? '')
  }, [employee.id, employee.profile_id])

  const sortedOptions = useMemo(
    () => sortProfilesByEmailMatch(data?.profiles ?? [], employee.email),
    [data?.profiles, employee.email],
  )

  const taken = data?.takenProfileIds ?? new Set<string>()

  const save = () => {
    const next = selected || null
    update.mutate(
      { id: employee.id, profile_id: next },
      { onSuccess: onClose },
    )
  }

  return (
    <Modal
      title="Link app login"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={update.isPending || isLoading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {update.isPending ? 'Saving…' : 'Save link'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{employee.full_name}</span>
          {employee.email ? (
            <>
              {' '}
              · <span className="tabular-nums">{employee.email}</span>
            </>
          ) : null}
        </p>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading users…</p>
        ) : (
          <div>
            <label htmlFor="link-emp-profile" className="block text-sm font-medium text-gray-700 mb-1">
              App user
            </label>
            <select
              id="link-emp-profile"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
            >
              <option value="">No login linked</option>
              {sortedOptions.map((p) => {
                const disabled = taken.has(p.id) && p.id !== employee.profile_id
                return (
                  <option key={p.id} value={p.id} disabled={disabled}>
                    {p.full_name} ({p.email}) — {p.app_role.replace(/_/g, ' ')}
                    {disabled ? ' · in use' : ''}
                  </option>
                )
              })}
            </select>
            <p className="text-xs text-muted-foreground mt-2">
              CRM dashboards resolve territory from <code className="text-[10px]">employees.profile_id</code>. Change
              or clear this link if HR reassigned accounts.
            </p>
          </div>
        )}
        {update.error ? <p className="text-sm text-red-600">{getErrorMessage(update.error)}</p> : null}
      </div>
    </Modal>
  )
}
