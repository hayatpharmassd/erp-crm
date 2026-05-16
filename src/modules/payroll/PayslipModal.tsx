import Modal from '../../components/ui/Modal'
import { useSettingsStore } from '../../store/useSettingsStore'
import { formatDate } from '../../lib/utils'
import type { PayrollRunItemWithEmployee } from './usePayrollRunItems'
import type { PayrollRun } from './usePayrollRuns'

interface Props {
  item: PayrollRunItemWithEmployee
  run: PayrollRun
  onClose: () => void
}

export default function PayslipModal({ item, run, onClose }: Props) {
  const companyName = useSettingsStore((s) => s.companyName)
  const isUSD = item.currency === 'USD'

  const base      = isUSD ? item.salary_usd : item.salary_ssp
  const gross     = isUSD ? item.gross_pay_usd : item.gross_pay_ssp
  const taxDed    = item.tax_deduction
  const otherDed  = item.other_deduction
  const net       = isUSD ? item.net_pay_usd : item.net_pay_ssp
  const taxPct    = item.employee?.tax_percentage ?? 0
  const otherLbl  = item.employee?.other_deductions_label || 'Other Deduction'
  const bonusLines = [
    { label: 'Year-end bonus', amount: item.bonus_year_end ?? 0 },
    { label: 'Sales target bonus', amount: item.bonus_sales_target ?? 0 },
    { label: 'Employee of the month', amount: item.bonus_employee_of_month ?? 0 },
    { label: 'End of service payment', amount: item.end_of_service_payment ?? 0 },
  ].filter((b) => b.amount > 0)
  const fmtAmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2 })

  return (
    <>
      {/* Print-only: hide everything except the payslip content */}
      <style>{`
        @media print {
          body > * { visibility: hidden !important; }
          .payslip-printable { visibility: visible !important; position: fixed; inset: 0; padding: 2rem; background: white; }
          .payslip-printable * { visibility: visible !important; }
        }
      `}</style>
      <Modal
        title="Payslip"
        onClose={onClose}
        footer={
          <>
            <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 print:hidden">Close</button>
            <button onClick={() => window.print()} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 print:hidden">Print / Save PDF</button>
          </>
        }
      >
        <div className="payslip-printable space-y-4 text-sm">
          {/* Header */}
          <div className="text-center border-b border-gray-200 pb-4">
            <h2 className="text-lg font-bold text-gray-900">{companyName}</h2>
            <p className="text-gray-500 text-xs uppercase tracking-wide mt-0.5">Payslip</p>
          </div>

          {/* Period + Employee */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-gray-400 uppercase tracking-wide">Employee</p>
              <p className="font-semibold text-gray-900">{item.employee?.full_name ?? '—'}</p>
              {item.employee?.position && <p className="text-xs text-gray-500">{item.employee.position}</p>}
              {item.employee?.department && <p className="text-xs text-gray-500">{item.employee.department}</p>}
            </div>
            <div className="text-right">
              <p className="text-xs text-gray-400 uppercase tracking-wide">Pay Period</p>
              <p className="font-semibold text-gray-900">{run.month_label}</p>
              <p className="text-xs text-gray-500">Issued: {formatDate(run.created_at)}</p>
              <p className="text-xs text-gray-500 capitalize">Method: {item.payment_method}</p>
            </div>
          </div>

          {/* Earnings & Deductions */}
          <div className="rounded-lg border border-gray-200 overflow-hidden">
            <div className="bg-gray-50 px-4 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wide">Earnings</div>
            <div className="px-4 py-3 flex justify-between border-b border-gray-100">
              <span className="text-gray-600">Base salary</span>
              <span className="font-mono">{fmtAmt(base)} {item.currency}</span>
            </div>
            {bonusLines.map((b) => (
              <div key={b.label} className="px-4 py-2 flex justify-between border-b border-gray-100">
                <span className="text-gray-600">{b.label}</span>
                <span className="font-mono text-emerald-700">+ {fmtAmt(b.amount)} {item.currency}</span>
              </div>
            ))}
            <div className="px-4 py-3 flex justify-between border-b border-gray-100 bg-gray-50/50">
              <span className="text-gray-600 font-medium">Gross pay</span>
              <span className="font-mono font-semibold">{fmtAmt(gross)} {item.currency}</span>
            </div>

            <div className="bg-gray-50 px-4 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wide">Deductions</div>
            {taxDed > 0 && (
              <div className="px-4 py-2 flex justify-between border-b border-gray-100">
                <span className="text-gray-600">Tax ({taxPct}%)</span>
                <span className="font-mono text-red-600">− {taxDed.toLocaleString(undefined, { minimumFractionDigits: 2 })} {item.currency}</span>
              </div>
            )}
            {otherDed > 0 && (
              <div className="px-4 py-2 flex justify-between border-b border-gray-100">
                <span className="text-gray-600">{otherLbl}</span>
                <span className="font-mono text-red-600">− {otherDed.toLocaleString(undefined, { minimumFractionDigits: 2 })} {item.currency}</span>
              </div>
            )}
            {taxDed === 0 && otherDed === 0 && (
              <div className="px-4 py-2 text-gray-400 text-xs">No deductions</div>
            )}

            <div className="bg-blue-50 px-4 py-3 flex justify-between">
              <span className="font-semibold text-gray-900">Net Pay</span>
              <span className="font-mono font-bold text-blue-700 text-base">{net.toLocaleString(undefined, { minimumFractionDigits: 2 })} {item.currency}</span>
            </div>
          </div>

          {item.notes && (
            <p className="text-xs text-gray-500 border-t pt-3">Notes: {item.notes}</p>
          )}

          <p className="text-center text-xs text-gray-400">Generated by {companyName} · {new Date().toLocaleDateString()}</p>
        </div>
      </Modal>
    </>
  )
}
