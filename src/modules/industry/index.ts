export type { IndustryType, IndustryCapability, IndustryProfile, InvoiceGridColumnDef } from './types'
export { INDUSTRY_TYPES, DEFAULT_INDUSTRY_TYPE } from './types'
export { INDUSTRY_REGISTRY, getIndustryProfile, getInvoiceGridColumns, hasIndustryCapability } from './registry'
export { resolveIndustryType, normalizeIndustryType, isIndustryType } from './resolveIndustry'
export {
  useIndustryType,
  useIndustryProfile,
  useIndustryCapability,
  useInvoiceGridColumns,
  usePharmaErpActive,
  isPharmaErpActive,
  isIndustryCapabilityActive,
} from './useIndustry'
export { mergeIndustryNavIntoItems } from './industryNav'
export { default as BusinessModeSwitcher } from './components/BusinessModeSwitcher'
