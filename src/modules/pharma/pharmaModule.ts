import type { ModulesEnabled } from '@/store/useSettingsStore'
import { isPharmaErpActive } from '@/modules/industry/useIndustry'
import { resolveIndustryType } from '@/modules/industry/resolveIndustry'
import type { IndustryType } from '@/modules/industry/types'

/** Standalone Pharma ERP leaf module — active only when business mode is PHARMA. */
export const PHARMA_MODULE_KEY = 'pharma_erp' as const

export function isPharmaErpEnabled(
  modules: ModulesEnabled | null | undefined,
  industryType?: IndustryType | null,
): boolean {
  const industry = industryType ?? resolveIndustryType(modules)
  return isPharmaErpActive(industry, modules ?? null)
}

export const GXP_REASON_CODES = [
  'Damage',
  'Correction',
  'Return',
  'PricingError',
  'Duplicate',
  'ExpiryWriteOff',
  'Theft',
  'Recount',
  'Other',
] as const
