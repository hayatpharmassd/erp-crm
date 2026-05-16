/** JSON from public.get_my_payroll_linkage_status() */
export type PayrollLinkageState =
  | 'not_authenticated'
  | 'no_profile_email'
  | 'linked'
  | 'linked_inactive'
  | 'email_match_unlinked'
  | 'ambiguous_email'
  | 'no_employee_row'

export type PayrollLinkageStatus = {
  state: PayrollLinkageState
  employee_id?: string
  full_name?: string
  is_active?: boolean
  count?: number
  hint?: string
}
