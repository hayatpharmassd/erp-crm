import { useState, useMemo } from 'react'
import Modal from '../../components/ui/Modal'
import { useAddPayable } from './useAddPayable'
import { useUpdatePayable } from './useUpdatePayable'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useEmployees } from '../payroll/useEmployees'
import { useAuth } from '../../hooks/useAuth'
import { canManageEmployeeSavings } from '../payroll/employeeSavingsAccess'
import { todayISO } from '../../lib/utils'
import type { Payable } from './usePayables'

export type PayableKind = 'supplier' | 'trust_depositor' | 'employee_savings'

interface Props {
  onClose: () => void
  initialData?: Payable
}

export default function NewPayableModal({ onClose, initialData }: Props) {
  const { effectiveRole } = useAuth()
  const allowEmployeeSavings = canManageEmployeeSavings(effectiveRole)
  const addMutation = useAddPayable()
  const updateMutation = useUpdatePayable()
  const { data: accounts = [] } = useAccounts()
  const { data: empResult } = useEmployees({ page: 0, pageSize: 500 })
  const employees = useMemo(() => empResult?.data ?? [], [empResult?.data])
  const isEdit = !!initialData

  const [payableKind, setPayableKind] = useState<PayableKind>((initialData?.payable_kind as PayableKind) ?? 'supplier')
  const [date, setDate] = useState(initialData?.date ?? todayISO())
  const [vendor, setVendor] = useState(initialData?.vendor_name ?? '')
  const [desc, setDesc] = useState(initialData?.description ?? '')
  const [amtUSD, setAmtUSD] = useState(initialData ? String(initialData.amount_usd) : '')
  const [amtSSP, setAmtSSP] = useState(initialData ? String(initialData.amount_ssp) : '')
  const [dueDate, setDueDate] = useState(initialData?.due_date ?? '')
  const [acctId, setAcctId] = useState(initialData?.account_id ?? '')
  const [employeeId, setEmployeeId] = useState(initialData?.employee_id ?? '')

  const effectivePayableKind = !allowEmployeeSavings && payableKind === 'employee_savings' ? 'supplier' : payableKind

  const isPending = isEdit ? updateMutation.isPending : addMutation.isPending
  const error = isEdit ? updateMutation.error : addMutation.error

  const liabilityAccounts = useMemo(
    () => accounts.filter((a) => a.is_active && a.type === 'liability'),
    [accounts],
  )

  const resolvedVendorName = useMemo(() => {
    const v = vendor.trim()
    if (!v) return ''
    if (effectivePayableKind === 'trust_depositor') {
      return v.toLowerCase().startsWith('trust deposit') ? v : `Trust deposit — ${v}`
    }
    if (effectivePayableKind === 'employee_savings') {
      const emp = employees.find((e) => e.id === employeeId)
      const base = emp?.full_name ?? v
      return base.toLowerCase().includes('employee savings') ? base : `Employee savings — ${base}`
    }
    return v
  }, [vendor, effectivePayableKind, employeeId, employees])

  const submit = () => {
    if (!resolvedVendorName) return
    if (effectivePayableKind === 'employee_savings' && !employeeId && !vendor.trim()) return

    const payload = {
      date,
      vendor_name: resolvedVendorName,
      description: desc || undefined,
      amount_usd: parseFloat(amtUSD) || 0,
      amount_ssp: parseFloat(amtSSP) || 0,
      due_date: dueDate || undefined,
      account_id: acctId || undefined,
      payable_kind: effectivePayableKind,
      employee_id: effectivePayableKind === 'employee_savings' ? (employeeId || null) : null,
    }

    if (isEdit) {
      updateMutation.mutate({ id: initialData!.id, ...payload }, { onSuccess: onClose })
    } else {
      addMutation.mutate(payload, { onSuccess: onClose })
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Payable' : 'New Payable'} onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
          <button type="button" onClick={submit} disabled={isPending} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
            {isPending ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground rounded-md border border-border bg-muted/30 px-3 py-2">
          Use <strong>Trust deposit</strong> for individuals who leave cash with you (withdrawable anytime — liability, not revenue).
          {allowEmployeeSavings && (
            <>
              {' '}
              Use <strong>Employee savings</strong> for manual liability adjustments (most savings movement is from{' '}
              <strong>Payroll → Staff savings</strong> or payroll cash splits).
            </>
          )}
        </p>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Payable type</label>
          <select value={effectivePayableKind} onChange={(e) => setPayableKind(e.target.value as PayableKind)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
            <option value="supplier">Supplier / vendor bill</option>
            <option value="trust_depositor">Trust deposit (individual)</option>
            {allowEmployeeSavings && (
              <option value="employee_savings">Employee savings / withheld balance</option>
            )}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Due Date</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>

        {effectivePayableKind === 'employee_savings' && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Employee (HR record)</label>
            <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
              <option value="">— Select employee —</option>
              {employees.filter((e) => e.is_active).map((e) => (
                <option key={e.id} value={e.id}>{e.full_name}{e.department ? ` · ${e.department}` : ''}</option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {effectivePayableKind === 'supplier' ? 'Vendor name' : effectivePayableKind === 'trust_depositor' ? 'Depositor name' : 'Display note (optional if employee selected)'}
          </label>
          <input type="text" value={vendor} onChange={(e) => setVendor(e.target.value)}
            placeholder={effectivePayableKind === 'trust_depositor' ? 'e.g. Mary Akol' : 'Vendor or label'}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          {effectivePayableKind !== 'supplier' && (
            <p className="text-xs text-muted-foreground mt-1">Saved as: <span className="font-medium">{resolvedVendorName || '…'}</span></p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
          <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Optional"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Amount (USD)</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={amtUSD} onChange={(e) => setAmtUSD(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Amount (SSP)</label>
            <input type="number" step="0.01" min="0" placeholder="0.00" value={amtSSP} onChange={(e) => setAmtSSP(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Credit liability account (optional)</label>
          <select value={acctId} onChange={(e) => setAcctId(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500">
            <option value="">None (use default Accounts Payable behaviour)</option>
            {liabilityAccounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>
            ))}
          </select>
        </div>

        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(error)}</p>}
      </div>
    </Modal>
  )
}
