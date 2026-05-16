import { create } from 'zustand'
import { isOrgModuleEnabled } from '../modules/admin/moduleConfig'
import { resolveIndustryType } from '../modules/industry/resolveIndustry'
import type { IndustryType } from '../modules/industry/types'

export interface ModulesEnabled {
  erp?: boolean
  accounting?: boolean
  crm?: boolean
  hr?: boolean
  forex?: boolean
  daily_collections?: boolean
  due_collections?: boolean
  invoices?: boolean
  accounts?: boolean
  transfers?: boolean
  audit?: boolean
  receivables?: boolean
  payables?: boolean
  expenses?: boolean
  payroll?: boolean
  assets?: boolean
  reports?: boolean
  cashbook?: boolean
  hife_crm?: boolean
  pharma?: boolean
  pharma_erp?: boolean
  /** Canonical business mode — mirrored on system_settings.industry_type column. */
  industry_type?: IndustryType | string
  /** @deprecated Use industry_type */
  industry_profile?: string
  company_name?: string
  [key: string]: boolean | string | undefined
}

interface SettingsState {
  modulesEnabled: ModulesEnabled | null
  industryType: IndustryType
  companyName: string
  expenseApprovalThreshold: number
  setModulesEnabled: (m: ModulesEnabled, industryTypeColumn?: string | null) => void
  setIndustryType: (t: IndustryType) => void
  setCompanyName: (n: string) => void
  setExpenseApprovalThreshold: (t: number) => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  modulesEnabled: null,
  industryType: 'WHOLESALE',
  companyName: 'Wholesale Business',
  expenseApprovalThreshold: 500,
  setModulesEnabled: (modulesEnabled, industryTypeColumn) =>
    set({
      modulesEnabled,
      industryType: resolveIndustryType(modulesEnabled, industryTypeColumn),
      companyName: (modulesEnabled.company_name as string | undefined) ?? 'Wholesale Business',
    }),
  setIndustryType: (industryType) => set({ industryType }),
  setCompanyName: (companyName) => set({ companyName }),
  setExpenseApprovalThreshold: (expenseApprovalThreshold) => set({ expenseApprovalThreshold }),
}))

export function isModuleEnabled(
  enabled: ModulesEnabled | null,
  module: keyof ModulesEnabled | string,
): boolean {
  return isOrgModuleEnabled(enabled, String(module))
}
