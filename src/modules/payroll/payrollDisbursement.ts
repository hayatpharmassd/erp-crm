import type { Json } from '../../types/database'

export interface PayrollEmployeeLine {
  employee_id: string
  cash_paid?: number
  bonus_year_end?: number
  bonus_sales_target?: number
  bonus_employee_of_month?: number
  end_of_service_payment?: number
  /** When true, server applies compute_end_of_service_payment() if EOS amount is 0. */
  apply_calculated_eos?: boolean
  /** Future: pull sales-target amount from CRM when set. */
  bonus_sales_target_crm_commitment_id?: string | null
}

export function bonusTotal(line: PayrollEmployeeLine): number {
  return (
    (line.bonus_year_end ?? 0) +
    (line.bonus_sales_target ?? 0) +
    (line.bonus_employee_of_month ?? 0) +
    (line.end_of_service_payment ?? 0)
  )
}

export function buildPayrollDisbursementJson(
  activeIds: string[],
  _cashPaidById: Record<string, string>,
  extrasById: Record<string, PayrollEmployeeLine>,
  usdCashPaidFn: (id: string, netUsd: number) => number,
  netPayFn: (id: string) => number,
): Json {
  const rows: PayrollEmployeeLine[] = activeIds.map((id) => {
    const extras = extrasById[id] ?? { employee_id: id }
    const line: PayrollEmployeeLine = {
      employee_id: id,
      bonus_year_end: extras.bonus_year_end ?? 0,
      bonus_sales_target: extras.bonus_sales_target ?? 0,
      bonus_employee_of_month: extras.bonus_employee_of_month ?? 0,
      end_of_service_payment: extras.end_of_service_payment ?? 0,
      apply_calculated_eos: extras.apply_calculated_eos ?? false,
      bonus_sales_target_crm_commitment_id: extras.bonus_sales_target_crm_commitment_id ?? null,
    }
    const net = netPayFn(id)
    if (net > 0) {
      line.cash_paid = usdCashPaidFn(id, net)
    }
    return line
  })
  return rows as unknown as Json
}
