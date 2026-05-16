export type PayrollBonusType =
  | 'year_end'
  | 'sales_target'
  | 'employee_of_month'

export const PAYROLL_BONUS_OPTIONS: { value: PayrollBonusType; label: string }[] = [
  { value: 'year_end', label: 'End Year Bonus' },
  { value: 'sales_target', label: 'Sales Target Bonus' },
  { value: 'employee_of_month', label: 'Employee of the Month' },
]

export function bonusFieldForType(
  type: PayrollBonusType,
): 'bonus_year_end' | 'bonus_sales_target' | 'bonus_employee_of_month' {
  switch (type) {
    case 'year_end':
      return 'bonus_year_end'
    case 'sales_target':
      return 'bonus_sales_target'
    case 'employee_of_month':
      return 'bonus_employee_of_month'
  }
}
