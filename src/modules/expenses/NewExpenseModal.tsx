import { useState, useRef, useMemo } from 'react'
import Modal from '../../components/ui/Modal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import { useAddExpense } from './useAddExpense'
import { useUpdateExpense } from './useUpdateExpense'
import { useAccounts } from '../../core/accounts/useAccounts'
import { useSettingsStore } from '../../store/useSettingsStore'
import { useForexStore } from '../../store/useForexStore'
import { todayISO } from '../../lib/utils'
import type { Currency } from '../../types'
import type { Expense } from './useExpenses'

interface Props {
  onClose: () => void
  initialData?: Expense
  variant?: 'direct' | 'claim'
}

const MAX_SIZE = 5 * 1024 * 1024

const inputCls = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500'

export default function NewExpenseModal({ onClose, initialData, variant = 'direct' }: Props) {
  const addMutation = useAddExpense()
  const updateMutation = useUpdateExpense()
  const { data: accounts = [] } = useAccounts()
  const threshold = useSettingsStore((s) => s.expenseApprovalThreshold)
  const forexRate = useForexStore((s) => s.forexRate)
  const isEdit = !!initialData
  const isClaimFlow = !isEdit && variant === 'claim'
  const fileRef = useRef<HTMLInputElement>(null)

  const [date, setDate] = useState(initialData?.date ?? todayISO())
  const [desc, setDesc] = useState(initialData?.description ?? '')
  const [amount, setAmount] = useState(initialData ? String(initialData.amount) : '')
  const [currency, setCurrency] = useState<Currency>((initialData?.currency as Currency) ?? 'USD')
  const [category, setCategory] = useState(initialData?.category ?? '')
  const [paymentAcctId, setPaymentAcctId] = useState(initialData?.account_id ?? '')
  const [debitAcctId, setDebitAcctId] = useState(initialData?.debit_account_id ?? '')
  const [receiptFile, setReceiptFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState('')
  const [formError, setFormError] = useState('')
  const [showConfirm, setShowConfirm] = useState(false)

  const expenseAccounts = useMemo(
    () => accounts.filter((a) => a.is_active && a.type === 'expense'),
    [accounts],
  )
  const paymentAccounts = useMemo(() => accounts.filter((a) => a.is_active), [accounts])

  const isPending = isEdit ? updateMutation.isPending : addMutation.isPending
  const mutationError = isEdit ? updateMutation.error : addMutation.error
  const errorMsg = mutationError
    ? ((mutationError as { message?: string })?.message ?? String(mutationError))
    : formError || ''

  const amtNum = parseFloat(amount) || 0
  const amtUSD = currency === 'USD' ? amtNum : forexRate ? amtNum / forexRate : amtNum
  const aboveThreshold = !isEdit && !isClaimFlow && threshold > 0 && amtUSD >= threshold

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null
    if (!f) { setReceiptFile(null); return }
    if (f.size > MAX_SIZE) { setFileError('File must be under 5 MB'); return }
    setFileError('')
    setReceiptFile(f)
  }

  function doSave() {
    const payload = {
      date,
      description: desc,
      amount: parseFloat(amount),
      currency,
      category: category || undefined,
      account_id: isClaimFlow ? undefined : (paymentAcctId || undefined),
      debit_account_id: isClaimFlow ? undefined : (debitAcctId || undefined),
    }
    if (isEdit) {
      updateMutation.mutate({ id: initialData!.id, ...payload }, { onSuccess: onClose })
    } else {
      addMutation.mutate(
        { ...payload, receiptFile, entry_kind: isClaimFlow ? 'claim' : 'direct' },
        { onSuccess: onClose },
      )
    }
    setShowConfirm(false)
  }

  function submit() {
    setFormError('')
    if (!desc.trim()) { setFormError('Description is required.'); return }
    if (!parseFloat(amount)) { setFormError('Enter a valid amount.'); return }
    if (aboveThreshold) { setShowConfirm(true); return }
    doSave()
  }

  return (
    <>
      <Modal
        title={isEdit ? 'Edit Expense' : isClaimFlow ? 'Submit expense claim' : 'New expense'}
        onClose={onClose}
        footer={
          <>
            <button type="button" onClick={onClose}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">
              Cancel
            </button>
            <button type="button" onClick={submit} disabled={isPending}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60">
              {isPending ? 'Saving…' : isClaimFlow ? 'Submit claim' : 'Save'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {isClaimFlow && (
            <p className="rounded-md border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
              Submit your claim with an optional receipt. An accountant, CEO, or admin assigns the expense account on approval.
              The accounting assistant pays from the chosen cash or bank account when reimbursing you.
            </p>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
            <input type="text" value={desc} onChange={(e) => setDesc(e.target.value)}
              placeholder="What was this for?" className={inputCls} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Amount</label>
              <input type="number" step="0.01" min="0" placeholder="0.00" value={amount}
                onChange={(e) => setAmount(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} className={inputCls}>
                <option value="USD">USD</option>
                <option value="SSP">SSP</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Category</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              <option value="">— Select category —</option>
              <option>Operational</option>
              <option>General &amp; Administrative</option>
              <option>Transport &amp; Logistics</option>
              <option>Utilities</option>
              <option>Rent &amp; Facilities</option>
              <option>Staff &amp; Labour</option>
              <option>IT &amp; Technology</option>
              <option>Legal &amp; Compliance</option>
              <option>Marketing &amp; Sales</option>
              <option>Repairs &amp; Maintenance</option>
              <option>Banking &amp; Finance</option>
              <option>Miscellaneous</option>
            </select>
          </div>

          {!isClaimFlow && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Expense account</label>
              <select value={debitAcctId} onChange={(e) => setDebitAcctId(e.target.value)} className={inputCls}>
                <option value="">— Default (general expense bucket) —</option>
                {expenseAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                ))}
              </select>
            </div>
          )}

          {!isClaimFlow && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Paid from account</label>
              <select value={paymentAcctId} onChange={(e) => setPaymentAcctId(e.target.value)} className={inputCls}>
                <option value="">None (use system Cash for the journal credit)</option>
                {paymentAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.type}) · {a.currency}</option>
                ))}
              </select>
            </div>
          )}

          {!isEdit && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Receipt (PDF / JPG / PNG, max 5 MB)</label>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,image/jpeg,image/png,application/pdf"
                onChange={handleFile}
                className="w-full text-sm text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-blue-700 hover:file:bg-blue-100"
              />
              {receiptFile && <p className="text-xs text-green-600 mt-1">{receiptFile.name}</p>}
              {fileError && <p className="text-xs text-red-600 mt-1">{fileError}</p>}
            </div>
          )}

          {aboveThreshold && (
            <p className="text-xs text-amber-600">
              Amount exceeds approval threshold (${threshold.toLocaleString()} USD) — will require accountant approval.
            </p>
          )}

          {errorMsg && (
            <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{errorMsg}</p>
          )}
        </div>
      </Modal>

      {showConfirm && (
        <ConfirmModal
          title="Expense Requires Approval"
          confirmLabel="Submit for Approval"
          variant="warning"
          isPending={isPending}
          onConfirm={doSave}
          onCancel={() => setShowConfirm(false)}
        >
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-gray-500">Description:</span>
              <span className="truncate ml-2 max-w-[160px]">{desc}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Amount:</span>
              <span className="font-mono">{amtNum.toLocaleString()} {currency}</span>
            </div>
            <p className="text-amber-700 mt-1">
              This expense exceeds the ${threshold.toLocaleString()} USD threshold and will be sent for accountant approval.
            </p>
          </div>
        </ConfirmModal>
      )}
    </>
  )
}
