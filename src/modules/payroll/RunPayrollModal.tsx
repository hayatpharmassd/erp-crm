import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import { useEmployees } from './useEmployees'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { computeAndInsertCashbookEntry } from '../cashbook/useAddCashbookEntry'
import { useForexStore } from '../../store/useForexStore'
import { formatCurrency, formatUSD, formatSSP, currentMonthLabel, todayISO, getErrorMessage, clientRandomUUID } from '../../lib/utils'
import { withAudit } from '../../lib/audit'
import type { Json } from '../../types/database'
import { useEmployeeAdvanceTotals } from './useSalaryAdvances'
import { buildPayrollDisbursementJson, type PayrollEmployeeLine } from './payrollDisbursement'
import { computePayrollPreview } from './payrollCalculations'
import { computeEndOfServicePayment } from './endOfService'
import {
  PAYROLL_BONUS_OPTIONS,
  bonusFieldForType,
  type PayrollBonusType,
} from './payrollBonuses'
import type { Employee } from './useEmployees'

interface Props { onClose: () => void }

const EMPTY_EMPLOYEES: Employee[] = []
const BONUS_NONE = ''

function usdCashPaid(e: Employee, netUsd: number, cashPaidById: Record<string, string>): number {
  if (e.currency !== 'USD') return 0
  const raw = parseFloat(cashPaidById[e.id] ?? '')
  return Number.isFinite(raw) ? Math.max(0, Math.min(raw, netUsd)) : netUsd
}

function activeBonusType(line: PayrollEmployeeLine | undefined): PayrollBonusType | '' {
  if (!line) return ''
  if ((line.bonus_year_end ?? 0) > 0) return 'year_end'
  if ((line.bonus_sales_target ?? 0) > 0) return 'sales_target'
  if ((line.bonus_employee_of_month ?? 0) > 0) return 'employee_of_month'
  return ''
}

function activeBonusAmount(line: PayrollEmployeeLine | undefined, type: PayrollBonusType | ''): number {
  if (!type || !line) return 0
  return line[bonusFieldForType(type)] ?? 0
}

export default function RunPayrollModal({ onClose }: Props) {
  const { user } = useAuth()
  const { data: empResult, isLoading } = useEmployees({ page: 0, pageSize: 500 })
  const forexRate = useForexStore((s) => s.forexRate)
  const [monthLabel, setMonthLabel] = useState(currentMonthLabel())
  const [showConfirm, setShowConfirm] = useState(false)
  const [emailPayslips, setEmailPayslips] = useState(true)
  const [cashPaidById, setCashPaidById] = useState<Record<string, string>>({})
  const [extrasById, setExtrasById] = useState<Record<string, PayrollEmployeeLine>>({})

  const employees = empResult?.data ?? EMPTY_EMPLOYEES
  const active = useMemo(() => employees.filter((e) => e.is_active), [employees])
  const activeEmployeeIds = useMemo(() => active.map((e) => e.id), [active])
  const { data: advanceByEmp } = useEmployeeAdvanceTotals(activeEmployeeIds)

  const extrasFor = useCallback((e: Employee): PayrollEmployeeLine => ({
    ...extrasById[e.id],
    employee_id: e.id,
  }), [extrasById])

  const previewFor = useCallback(
    (e: Employee) => computePayrollPreview(e, advanceByEmp, extrasFor(e)),
    [advanceByEmp, extrasFor],
  )

  const advanceKey = useMemo(
    () =>
      activeEmployeeIds
        .map((id) => {
          const t = advanceByEmp?.[id]
          return `${id}:${t?.usd ?? 0}:${t?.ssp ?? 0}`
        })
        .join('|'),
    [activeEmployeeIds, advanceByEmp],
  )

  const seededRef = useRef('')

  useEffect(() => {
    const seedKey = `${activeEmployeeIds.join(',')}|${advanceKey}`
    if (seededRef.current === seedKey) return
    seededRef.current = seedKey

    setCashPaidById((prev) => {
      const next: Record<string, string> = {}
      for (const e of active) {
        if (e.currency === 'USD') {
          next[e.id] = prev[e.id] ?? String(previewFor(e).net)
        }
      }
      const prevKeys = Object.keys(prev).sort().join(',')
      const nextKeys = Object.keys(next).sort().join(',')
      if (prevKeys === nextKeys && Object.keys(next).every((id) => prev[id] === next[id])) {
        return prev
      }
      return next
    })
  }, [active, activeEmployeeIds, advanceKey, previewFor])

  const totals = useMemo(() => {
    let grossUsd = 0
    let grossSsp = 0
    let netUsd = 0
    let netSsp = 0
    let bonusUsd = 0
    let bonusSsp = 0
    let eosUsd = 0
    let eosSsp = 0
    for (const e of active) {
      const p = previewFor(e)
      const ex = extrasFor(e)
      if (e.currency === 'USD') {
        grossUsd += p.gross
        netUsd += p.net
        bonusUsd += p.bonuses
        eosUsd += ex.end_of_service_payment ?? 0
      } else {
        grossSsp += p.gross
        netSsp += p.net
        bonusSsp += p.bonuses
        eosSsp += ex.end_of_service_payment ?? 0
      }
    }
    return { grossUsd, grossSsp, netUsd, netSsp, bonusUsd, bonusSsp, eosUsd, eosSsp }
  }, [active, previewFor, extrasFor])

  const cashOutUsd = useMemo(
    () =>
      active
        .filter((e) => e.currency === 'USD')
        .reduce((s, e) => s + usdCashPaid(e, previewFor(e).net, cashPaidById), 0),
    [active, cashPaidById, previewFor],
  )
  const cashOutSsp = totals.netSsp
  const toSavingsUsd = useMemo(
    () =>
      active
        .filter((e) => e.currency === 'USD')
        .reduce((s, e) => {
          const net = previewFor(e).net
          return s + (net - usdCashPaid(e, net, cashPaidById))
        }, 0),
    [active, cashPaidById, previewFor],
  )

  const disbursementJson: Json = useMemo(
    () =>
      buildPayrollDisbursementJson(
        activeEmployeeIds,
        cashPaidById,
        extrasById,
        (id, netUsd) => {
          const e = active.find((x) => x.id === id)
          return e ? usdCashPaid(e, netUsd, cashPaidById) : netUsd
        },
        (id) => {
          const e = active.find((x) => x.id === id)
          return e ? previewFor(e).net : 0
        },
      ),
    [active, activeEmployeeIds, cashPaidById, extrasById, previewFor],
  )

  function patchExtras(id: string, patch: Partial<PayrollEmployeeLine>) {
    setExtrasById((prev) => ({
      ...prev,
      [id]: {
        bonus_year_end: 0,
        bonus_sales_target: 0,
        bonus_employee_of_month: 0,
        end_of_service_payment: 0,
        ...prev[id],
        employee_id: id,
        ...patch,
      },
    }))
  }

  function setBonus(id: string, type: PayrollBonusType | '', amount: number) {
    patchExtras(id, {
      bonus_year_end: 0,
      bonus_sales_target: 0,
      bonus_employee_of_month: 0,
      ...(type === 'year_end' ? { bonus_year_end: amount } : {}),
      ...(type === 'sales_target' ? { bonus_sales_target: amount } : {}),
      ...(type === 'employee_of_month' ? { bonus_employee_of_month: amount } : {}),
    })
  }

  function applyCalculatedEos(emp: Employee) {
    const amount = computeEndOfServicePayment(emp)
    patchExtras(emp.id, {
      end_of_service_payment: amount,
      apply_calculated_eos: amount > 0,
    })
  }

  const runPayroll = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error('You must be signed in to run payroll.')

      const pendingId = clientRandomUUID()
      return withAudit(
        {
          action: 'INSERT',
          module: 'HR',
          tableName: 'payroll_runs',
          recordId: pendingId,
          resourceLabel: `Payroll run ${monthLabel}`,
          loadBefore: async () => ({
            month_label: monthLabel,
            employee_count: active.length,
            cash_out_usd: cashOutUsd,
            cash_out_ssp: cashOutSsp,
            to_savings_usd: toSavingsUsd,
            disbursement: disbursementJson,
          }),
        },
        async () => {
          const { data: runId, error } = await supabase.rpc('run_payroll', {
            month_label: monthLabel,
            run_by_id: user.id,
            p_disbursement: disbursementJson,
          })
          if (error) throw error
          if (!runId) throw new Error('Payroll run did not complete — check permissions or try again.')

          const today = todayISO()
          const desc = `Payroll: ${monthLabel}`

          if (cashOutUsd > 0) {
            try {
              await computeAndInsertCashbookEntry({
                ledger_type: 'cash_usd',
                date: today,
                description: desc,
                amount_in: 0,
                amount_out: cashOutUsd,
                source: 'payroll',
                created_by: user?.id ?? null,
              })
            } catch { /* best-effort */ }
          }

          if (cashOutSsp > 0) {
            try {
              await computeAndInsertCashbookEntry({
                ledger_type: 'cash_ssp',
                date: today,
                description: desc,
                amount_in: 0,
                amount_out: cashOutSsp,
                forex_rate_used: forexRate ?? null,
                source: 'payroll',
                created_by: user?.id ?? null,
              })
            } catch { /* best-effort */ }
          }

          return { run_id: runId, month_label: monthLabel }
        },
      )
    },
    onSuccess: async (result) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.payrollRuns.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.hr.all() })
      queryClient.invalidateQueries({ queryKey: ['payroll', 'linkage_status'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.payables.all() })
      queryClient.invalidateQueries({ queryKey: ['employee_savings_overview'] })
      queryClient.invalidateQueries({ queryKey: queryKeys.salaryAdvances.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_usd') })
      queryClient.invalidateQueries({ queryKey: queryKeys.cashbook.byLedger('cash_ssp') })

      if (emailPayslips && result?.run_id) {
        const { data, error } = await supabase.functions.invoke('send-payroll-payslips', {
          body: { payroll_run_id: result.run_id },
        })
        const payload = data as { sent?: number; skipped?: number; failed?: number; error?: string } | null
        if (error) {
          toast.warning(`Payroll completed, but payslip emails failed: ${error.message}`)
        } else if (payload?.error) {
          toast.warning(`Payroll completed. ${payload.error}`)
        } else if ((payload?.sent ?? 0) > 0) {
          toast.success(`Payroll completed. Payslip emails sent to ${payload!.sent} employee(s).`)
        } else {
          toast.success('Payroll run completed.')
          if ((payload?.skipped ?? 0) > 0) {
            toast.info(`${payload!.skipped} employee(s) had no email on file.`)
          }
        }
      } else {
        toast.success('Payroll run completed.')
      }
      onClose()
    },
  })

  return (
    <>
      <Modal
        title="Run Payroll"
        onClose={onClose}
        wide
        footer={
          <>
            <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">Cancel</button>
            <button
              type="button"
              onClick={() => setShowConfirm(true)}
              disabled={runPayroll.isPending || active.length === 0}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {runPayroll.isPending ? 'Running…' : 'Run Payroll'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Month</label>
            <input type="month" value={monthLabel} onChange={(e) => setMonthLabel(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500" />
          </div>

          <p className="text-xs text-muted-foreground rounded-md border border-amber-200/80 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2">
            Optional <strong>bonus</strong> (dropdown per employee) and <strong>end-of-service</strong> payment add to gross.
            Sales Target bonuses can later link to <code className="text-[10px]">crm_commitments</code>.
            Tax and deductions apply to gross; advances are deducted after.
          </p>

          {isLoading ? (
            <div className="py-4 text-center text-sm text-gray-400">Loading employees…</div>
          ) : active.length === 0 ? (
            <div className="rounded bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-700">No active employees found.</div>
          ) : (
            <>
              <div className="overflow-x-auto max-h-[28rem]">
                <table className="w-full text-sm min-w-[960px]">
                  <thead className="sticky top-0 bg-white dark:bg-card z-[1]">
                    <tr className="border-b border-gray-100 text-left text-xs font-medium text-gray-500 uppercase tracking-wide">
                      <th className="pb-2 pr-2">Employee</th>
                      <th className="pb-2 pr-2">Bonus (optional)</th>
                      <th className="pb-2 pr-2 text-right">End of service</th>
                      <th className="pb-2 pr-2 text-right">Gross</th>
                      <th className="pb-2 pr-2 text-right">Net</th>
                      <th className="pb-2 text-right">Cash out</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {active.map((e) => {
                      const p = previewFor(e)
                      const ex = extrasFor(e)
                      const net = p.net
                      const cur = e.currency as 'USD' | 'SSP'
                      const remainder =
                        e.currency === 'USD' ? Math.max(0, net - usdCashPaid(e, net, cashPaidById)) : 0
                      const bonusType = activeBonusType(ex)
                      const bonusAmt = activeBonusAmount(ex, bonusType)
                      const suggestedEos = computeEndOfServicePayment(e)

                      return (
                        <tr key={e.id}>
                          <td className="py-2 pr-2 align-top">
                            <p className="font-medium text-gray-900">{e.full_name}</p>
                            <p className="text-[10px] text-muted-foreground">{e.position ?? '—'} · {cur}</p>
                          </td>
                          <td className="py-2 pr-2 align-top">
                            <div className="flex flex-col gap-1 min-w-[11rem]">
                              <select
                                value={bonusType || BONUS_NONE}
                                onChange={(ev) => {
                                  const t = ev.target.value as PayrollBonusType | ''
                                  if (!t) setBonus(e.id, '', 0)
                                  else setBonus(e.id, t, activeBonusAmount(ex, t) || 0)
                                }}
                                className="rounded border border-gray-300 px-1 py-0.5 text-xs bg-background"
                              >
                                <option value={BONUS_NONE}>No bonus</option>
                                {PAYROLL_BONUS_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>{o.label}</option>
                                ))}
                              </select>
                              {bonusType && (
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  placeholder="Amount"
                                  value={bonusAmt > 0 ? String(bonusAmt) : ''}
                                  onChange={(ev) => {
                                    const n = parseFloat(ev.target.value)
                                    setBonus(e.id, bonusType, Number.isFinite(n) && n > 0 ? n : 0)
                                  }}
                                  className="w-full rounded border border-gray-300 px-1 py-0.5 text-right font-mono text-xs"
                                />
                              )}
                              {bonusType === 'sales_target' && (
                                <span className="text-[10px] text-muted-foreground leading-tight">
                                  CRM: link via <code>crm_commitments</code> (coming soon)
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 pr-2 align-top text-right">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              placeholder="0"
                              value={(ex.end_of_service_payment ?? 0) > 0 ? String(ex.end_of_service_payment) : ''}
                              onChange={(ev) => {
                                const n = parseFloat(ev.target.value)
                                patchExtras(e.id, {
                                  end_of_service_payment: Number.isFinite(n) && n > 0 ? n : 0,
                                  apply_calculated_eos: false,
                                })
                              }}
                              className="w-20 rounded border border-gray-300 px-1 py-0.5 text-right font-mono text-xs mb-0.5"
                            />
                            {e.hire_date && suggestedEos > 0 && (
                              <button
                                type="button"
                                onClick={() => applyCalculatedEos(e)}
                                className="block w-full text-[10px] text-primary hover:underline"
                                title={`${suggestedEos.toLocaleString()} (${cur}) — one month salary per completed year`}
                              >
                                Apply calc ({formatCurrency(suggestedEos, cur)})
                              </button>
                            )}
                          </td>
                          <td className="py-2 pr-2 text-right font-mono text-xs text-muted-foreground align-top">
                            {formatCurrency(p.gross, cur)}
                            {p.bonuses > 0 && (
                              <span className="block text-[10px] text-emerald-600">+{formatCurrency(p.bonuses, cur)}</span>
                            )}
                          </td>
                          <td className="py-2 pr-2 text-right font-mono text-xs font-medium align-top">
                            {formatCurrency(p.net, cur)}
                          </td>
                          <td className="py-2 text-right align-top">
                            {e.currency === 'USD' ? (
                              <div className="flex flex-col items-end gap-0.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0}
                                  max={net}
                                  value={cashPaidById[e.id] ?? ''}
                                  onChange={(ev) =>
                                    setCashPaidById((prev) => ({ ...prev, [e.id]: ev.target.value }))
                                  }
                                  className="w-28 rounded border border-gray-300 px-2 py-1 text-right font-mono text-xs"
                                />
                                {remainder > 0 && (
                                  <span className="text-[10px] text-emerald-700 dark:text-emerald-400">
                                    +{formatUSD(remainder)} to savings
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="font-mono text-xs text-muted-foreground">Full net (cash)</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 space-y-1.5 text-sm dark:bg-muted/30">
                <div className="flex justify-between">
                  <span className="text-gray-500">Active employees</span>
                  <span className="font-medium">{active.length}</span>
                </div>
                {(totals.bonusUsd > 0 || totals.bonusSsp > 0) && (
                  <div className="flex justify-between text-emerald-800 dark:text-emerald-300">
                    <span>Total bonuses</span>
                    <span className="font-medium">
                      {totals.bonusUsd > 0 ? formatUSD(totals.bonusUsd) : ''}
                      {totals.bonusUsd > 0 && totals.bonusSsp > 0 ? ' · ' : ''}
                      {totals.bonusSsp > 0 ? formatSSP(totals.bonusSsp) : ''}
                    </span>
                  </div>
                )}
                {(totals.eosUsd > 0 || totals.eosSsp > 0) && (
                  <div className="flex justify-between text-emerald-800 dark:text-emerald-300">
                    <span>End of service (in run)</span>
                    <span className="font-medium">
                      {totals.eosUsd > 0 ? formatUSD(totals.eosUsd) : ''}
                      {totals.eosUsd > 0 && totals.eosSsp > 0 ? ' · ' : ''}
                      {totals.eosSsp > 0 ? formatSSP(totals.eosSsp) : ''}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-500">Net payroll (USD)</span>
                  <span className="font-medium">{formatUSD(totals.netUsd)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Cash out — USD (cashbook)</span>
                  <span className="font-medium">{formatUSD(cashOutUsd)}</span>
                </div>
                {toSavingsUsd > 0 && (
                  <div className="flex justify-between text-emerald-800 dark:text-emerald-300">
                    <span>To internal savings (USD)</span>
                    <span className="font-medium">{formatUSD(toSavingsUsd)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-gray-500">Net payroll (SSP)</span>
                  <span className="font-medium">{formatSSP(totals.netSsp)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Cash out — SSP (cashbook)</span>
                  <span className="font-medium">{formatSSP(cashOutSsp)}</span>
                </div>
              </div>
            </>
          )}

          {runPayroll.error && (
            <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{getErrorMessage(runPayroll.error)}</p>
          )}
        </div>
      </Modal>

      {showConfirm && (
        <ConfirmModal
          title="Run Payroll"
          confirmLabel="Confirm & Run"
          isPending={runPayroll.isPending}
          error={runPayroll.error ? getErrorMessage(runPayroll.error) : null}
          onConfirm={() => runPayroll.mutate()}
          onCancel={() => setShowConfirm(false)}
        >
          <div className="rounded-lg bg-gray-50 p-3 space-y-1 text-xs dark:bg-muted/30">
            <div className="flex justify-between"><span className="text-gray-500">Month:</span><span>{monthLabel}</span></div>
            <div className="flex justify-between"><span className="text-gray-500">Employees:</span><span>{active.length}</span></div>
            {cashOutUsd > 0 && (
              <div className="flex justify-between">
                <span className="text-gray-500">Cashbook — USD out:</span>
                <span className="font-mono">{formatUSD(cashOutUsd)}</span>
              </div>
            )}
            {toSavingsUsd > 0 && (
              <div className="flex justify-between text-emerald-800">
                <span>To savings (USD):</span>
                <span className="font-mono">{formatUSD(toSavingsUsd)}</span>
              </div>
            )}
            {cashOutSsp > 0 && (
              <div className="flex justify-between">
                <span className="text-gray-500">Cashbook — SSP out:</span>
                <span className="font-mono">{formatSSP(cashOutSsp)}</span>
              </div>
            )}
            <p className="text-amber-600 mt-1">Creates payroll lines and debits cashbook by the cash amounts above.</p>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={emailPayslips}
              onChange={(e) => setEmailPayslips(e.target.checked)}
              className="mt-0.5 rounded border-border"
            />
            <span>
              Email payslips to employees
              <span className="block text-xs text-muted-foreground font-normal">
                Uses each employee&apos;s email (or linked login email). Requires Resend configured on the server.
              </span>
            </span>
          </label>
        </ConfirmModal>
      )}
    </>
  )
}
