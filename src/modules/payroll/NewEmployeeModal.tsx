import { useState, useEffect, useMemo } from 'react'
import Modal from '../../components/ui/Modal'
import { useAuth } from '../../hooks/useAuth'
import { useAddEmployee } from './useAddEmployee'
import { useUpdateEmployee } from './useUpdateEmployee'
import { useProfilesForPayrollLink, sortProfilesByEmailMatch } from './useProfilesForPayrollLink'
import { canManagePayrollStaff } from './payrollStaffAccess'
import type { Currency } from '../../types'
import type { Employee } from './useEmployees'

interface Props {
  onClose: () => void
  initialData?: Employee
  /** From Payroll page: switch to bulk import without saving. */
  onOpenImport?: () => void
}

export default function NewEmployeeModal({ onClose, initialData, onOpenImport }: Props) {
  const addMutation    = useAddEmployee()
  const updateMutation = useUpdateEmployee()
  const { effectiveRole } = useAuth()
  const canLinkProfiles = canManagePayrollStaff(effectiveRole)
  const { data: linkPick, isLoading: linkProfilesLoading } = useProfilesForPayrollLink({
    excludeEmployeeId: initialData?.id,
    enabled: canLinkProfiles,
  })
  const isEdit = !!initialData

  const [name, setName]         = useState(initialData?.full_name ?? '')
  const [position, setPosition] = useState(initialData?.position ?? '')
  const [dept, setDept]         = useState(initialData?.department ?? '')
  const [salaryUSD, setSalUSD]  = useState(initialData ? String(initialData.salary_usd) : '')
  const [salarySSP, setSalSSP]  = useState(initialData ? String(initialData.salary_ssp) : '')
  const [currency, setCurrency] = useState<Currency>((initialData?.currency as Currency) ?? 'USD')
  const [hireDate, setHireDate] = useState(initialData?.hire_date ?? '')
  const [phone, setPhone]       = useState(initialData?.phone ?? '')
  const [email, setEmail]       = useState(initialData?.email ?? '')
  const [taxPct, setTaxPct]     = useState(initialData ? String(initialData.tax_percentage) : '0')
  const [otherDed, setOtherDed] = useState(initialData ? String(initialData.other_deductions) : '0')
  const [otherLabel, setOtherLabel] = useState(initialData?.other_deductions_label ?? '')
  const [isActive, setIsActive] = useState(initialData?.is_active ?? true)
  const [linkedProfileId, setLinkedProfileId] = useState(initialData?.profile_id ?? '')

  useEffect(() => {
    setLinkedProfileId(initialData?.profile_id ?? '')
  }, [initialData?.id, initialData?.profile_id])

  const sortedLinkProfiles = useMemo(
    () => sortProfilesByEmailMatch(linkPick?.profiles ?? [], email),
    [linkPick?.profiles, email],
  )
  const takenProfileIds = linkPick?.takenProfileIds ?? new Set<string>()

  const isPending = isEdit ? updateMutation.isPending : addMutation.isPending
  const error = isEdit ? updateMutation.error : addMutation.error

  const submit = () => {
    if (!name.trim()) return
    const payload = {
      full_name: name, position: position || undefined, department: dept || undefined,
      salary_usd: parseFloat(salaryUSD) || 0, salary_ssp: parseFloat(salarySSP) || 0,
      currency, hire_date: hireDate || undefined, phone: phone || undefined, email: email || undefined,
      tax_percentage: parseFloat(taxPct) || 0,
      other_deductions: parseFloat(otherDed) || 0,
      other_deductions_label: otherLabel || '',
      ...(isEdit ? { is_active: isActive } : {}),
      ...(canLinkProfiles ? { profile_id: linkedProfileId ? linkedProfileId : null } : {}),
    }
    if (isEdit) {
      updateMutation.mutate({ id: initialData!.id, ...payload }, { onSuccess: onClose })
    } else {
      addMutation.mutate(payload, { onSuccess: onClose })
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Employee' : 'New Employee'} onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          <button onClick={submit} disabled={isPending} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
            {isPending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!isEdit && onOpenImport && (
          <p className="text-xs text-muted-foreground -mt-1">
            <button type="button" onClick={onOpenImport} className="font-medium text-primary hover:underline">
              Import many employees from CSV or Excel
            </button>
            {' '}
            instead of one at a time.
          </p>
        )}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Full Name</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Position</label>
            <input type="text" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Job title"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Department</label>
            <input type="text" value={dept} onChange={(e) => setDept(e.target.value)} placeholder="Department"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Pay Currency</label>
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
            <option value="USD">USD</option>
            <option value="SSP">SSP</option>
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Salary USD</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={salaryUSD} onChange={(e) => setSalUSD(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Salary SSP</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={salarySSP} onChange={(e) => setSalSSP(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Hire Date</label>
            <input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
            <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+211…"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Optional"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>
        {canLinkProfiles && (
          <div className="rounded-lg border border-gray-100 bg-gray-50/50 dark:bg-muted/30 p-3 space-y-2">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">App login link</p>
            {linkProfilesLoading ? (
              <p className="text-xs text-muted-foreground">Loading active users…</p>
            ) : (
              <>
                <div>
                  <label htmlFor="emp-linked-profile" className="block text-sm font-medium text-gray-700 mb-1">
                    Linked user account
                  </label>
                  <select
                    id="emp-linked-profile"
                    value={linkedProfileId}
                    onChange={(e) => setLinkedProfileId(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
                  >
                    <option value="">No login linked</option>
                    {sortedLinkProfiles.map((p) => {
                      const disabled =
                        takenProfileIds.has(p.id) && p.id !== initialData?.profile_id
                      return (
                        <option key={p.id} value={p.id} disabled={disabled}>
                          {p.full_name} ({p.email}) — {String(p.app_role).replace(/_/g, ' ')}
                          {disabled ? ' · in use elsewhere' : ''}
                        </option>
                      )
                    })}
                  </select>
                  <p className="text-[11px] text-muted-foreground mt-1.5 leading-snug">
                    CRM maps territory from this login. Rows that match the payroll email appear first.
                  </p>
                </div>
              </>
            )}
          </div>
        )}
        {isEdit && (
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="mt-0.5 rounded border-gray-300"
            />
            <span>
              <span className="font-medium text-gray-700">Active employee</span>
              <span className="block text-xs text-muted-foreground">Inactive staff are excluded from payroll runs</span>
            </span>
          </label>
        )}
        <div className="border-t border-gray-100 pt-3">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Deductions</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tax %</label>
              <input type="number" step="0.01" min="0" max="100" placeholder="0" value={taxPct} onChange={(e) => setTaxPct(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Other Deduction</label>
              <input type="number" step="0.01" min="0" placeholder="0.00" value={otherDed} onChange={(e) => setOtherDed(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
            </div>
          </div>
          <div className="mt-3">
            <label className="block text-sm font-medium text-gray-700 mb-1">Other Deduction Label</label>
            <input type="text" value={otherLabel} onChange={(e) => setOtherLabel(e.target.value)} placeholder="e.g. NHIF, Loan repayment"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>
        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(error)}</p>}
      </div>
    </Modal>
  )
}
