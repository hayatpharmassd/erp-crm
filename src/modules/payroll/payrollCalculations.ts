import type { Employee } from './useEmployees'
import { bonusTotal, type PayrollEmployeeLine } from './payrollDisbursement'

export interface PayrollPreview {
  base: number
  bonuses: number
  gross: number
  tax: number
  other: number
  advance: number
  net: number
}

export function advanceForEmployee(
  e: Employee,
  advanceByEmp: Record<string, { usd: number; ssp: number }> | undefined,
): number {
  const t = advanceByEmp?.[e.id]
  return e.currency === 'USD' ? (t?.usd ?? 0) : (t?.ssp ?? 0)
}

export function computePayrollPreview(
  e: Employee,
  advanceByEmp: Record<string, { usd: number; ssp: number }> | undefined,
  extras: PayrollEmployeeLine = { employee_id: e.id },
): PayrollPreview {
  const base = e.currency === 'USD' ? e.salary_usd : e.salary_ssp
  const bonuses = bonusTotal(extras)
  const gross = base + bonuses
  const tax = Math.round(gross * (e.tax_percentage / 100) * 100) / 100
  const other = e.other_deductions ?? 0
  const advance = advanceForEmployee(e, advanceByEmp)
  const net = Math.max(0, Math.round((gross - tax - other - advance) * 100) / 100)
  return { base, bonuses, gross, tax, other, advance, net }
}
