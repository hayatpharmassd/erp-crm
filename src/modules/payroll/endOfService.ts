import type { Employee } from './useEmployees'

/** Completed full years of service (hire → termination or as-of date). */
export function yearsOfService(
  hireDate: string,
  asOf: Date = new Date(),
  terminationDate?: string | null,
): number {
  const hire = new Date(`${hireDate}T00:00:00`)
  const end = terminationDate ? new Date(`${terminationDate}T00:00:00`) : asOf
  if (Number.isNaN(hire.getTime()) || Number.isNaN(end.getTime()) || end < hire) return 0
  const months =
    (end.getFullYear() - hire.getFullYear()) * 12 + (end.getMonth() - hire.getMonth())
  return Math.floor(months / 12)
}

/**
 * End-of-service accrual: one month of base salary per completed year of service.
 * Matches public.compute_end_of_service_payment() on the database.
 */
export function computeEndOfServicePayment(
  employee: Pick<Employee, 'hire_date' | 'currency' | 'salary_usd' | 'salary_ssp' | 'termination_date'>,
  asOf: Date = new Date(),
): number {
  if (!employee.hire_date) return 0
  const years = yearsOfService(employee.hire_date, asOf, employee.termination_date)
  if (years <= 0) return 0
  const monthly = employee.currency === 'USD' ? employee.salary_usd : employee.salary_ssp
  return Math.round(years * monthly * 100) / 100
}
