import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PiggyBank } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '../../lib/supabase'
import { formatUSD } from '../../lib/utils'
import Spinner from '../../components/ui/Spinner'
import EmployeeSavingsDepositModal from './EmployeeSavingsDepositModal'
import RecordPaymentModal from '../payables/RecordPaymentModal'
import type { Employee } from './useEmployees'
import type { Payable } from '../payables/usePayables'

export interface EmployeeSavingsRow {
  employee: Pick<Employee, 'id' | 'full_name' | 'currency' | 'savings_payable_id'>
  payable: Payable | null
}

export default function EmployeeStaffSavingsPanel() {
  const [depositFor, setDepositFor] = useState<Pick<Employee, 'id' | 'full_name'> | null>(null)
  const [withdrawPayable, setWithdrawPayable] = useState<Payable | null>(null)

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ['employee_savings_overview'],
    queryFn: async (): Promise<EmployeeSavingsRow[]> => {
      const { data: emps, error: e1 } = await supabase
        .from('employees')
        .select('id, full_name, currency, savings_payable_id')
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('full_name')
      if (e1) throw e1
      const list = emps ?? []
      const ids = list.map((r) => r.savings_payable_id).filter((x): x is string => !!x)
      const payById: Record<string, Payable> = {}
      if (ids.length) {
        const { data: pays, error: e2 } = await supabase.from('payables').select('*').in('id', ids)
        if (e2) throw e2
        for (const p of pays ?? []) payById[p.id] = p as Payable
      }
      return list.map((emp) => ({
        employee: emp as EmployeeSavingsRow['employee'],
        payable: emp.savings_payable_id ? payById[emp.savings_payable_id] ?? null : null,
      }))
    },
  })

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground flex gap-2 items-start">
        <PiggyBank className="w-5 h-5 shrink-0 text-foreground/70 mt-0.5" />
        <p>
          Internal staff savings are tracked as <strong>employee savings</strong> payables (liabilities). Only
          finance leadership roles can see this tab. <strong>SSP</strong> payroll is always paid in full as cash;
          for <strong>USD</strong> payroll you can send part of net pay to savings when running payroll.
        </p>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner size="md" />
        </div>
      ) : error ? (
        <p className="text-sm text-destructive">{String(error)}</p>
      ) : (
        <div className="rounded-xl border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 border-b border-border">
              <tr className="text-left">
                <th className="p-3 font-medium">Employee</th>
                <th className="p-3 font-medium">Pay currency</th>
                <th className="p-3 font-medium text-right">Savings balance (USD)</th>
                <th className="p-3 font-medium w-48">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ employee, payable }) => {
                const bal = payable?.outstanding_usd ?? 0
                return (
                  <tr key={employee.id}>
                    <td className="p-3 font-medium">{employee.full_name}</td>
                    <td className="p-3 text-muted-foreground">{employee.currency}</td>
                    <td className="p-3 text-right font-mono tabular-nums">{formatUSD(bal)}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => setDepositFor(employee)}>
                          Deposit
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={!payable || bal <= 0}
                          onClick={() => payable && setWithdrawPayable(payable)}
                        >
                          Withdraw
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No active employees.</p>}
        </div>
      )}

      {depositFor && (
        <EmployeeSavingsDepositModal
          employeeId={depositFor.id}
          employeeName={depositFor.full_name}
          onClose={() => setDepositFor(null)}
        />
      )}
      {withdrawPayable && (
        <RecordPaymentModal row={withdrawPayable} onClose={() => setWithdrawPayable(null)} />
      )}
    </div>
  )
}
