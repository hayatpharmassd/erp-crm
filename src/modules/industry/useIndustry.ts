import { useMemo } from 'react'
import { useSettingsStore } from '@/store/useSettingsStore'
import { isOrgModuleEnabled } from '@/modules/admin/moduleConfig'
import { PHARMA_MODULE_KEY } from '@/modules/pharma/pharmaModule'
import { getIndustryProfile, hasIndustryCapability } from './registry'
import type { IndustryCapability, IndustryType } from './types'
import { getInvoiceGridColumns } from './registry'

export function useIndustryType(): IndustryType {
  return useSettingsStore((s) => s.industryType)
}

export function useIndustryProfile() {
  const industryType = useIndustryType()
  return useMemo(() => getIndustryProfile(industryType), [industryType])
}

export function useIndustryCapability(capability: IndustryCapability): boolean {
  const industryType = useIndustryType()
  const modules = useSettingsStore((s) => s.modulesEnabled)
  return useMemo(
    () => isIndustryCapabilityActive(industryType, capability, modules),
    [industryType, capability, modules],
  )
}

export function useInvoiceGridColumns() {
  const industryType = useIndustryType()
  return useMemo(() => getInvoiceGridColumns(industryType), [industryType])
}

/** Pharma ERP UI: PHARMA business mode + org pharma_erp module (no pharma logic in core ledger). */
export function usePharmaErpActive(): boolean {
  const industryType = useIndustryType()
  const modules = useSettingsStore((s) => s.modulesEnabled)
  return useMemo(
    () => isPharmaErpActive(industryType, modules),
    [industryType, modules],
  )
}

export function isIndustryCapabilityActive(
  industryType: IndustryType,
  capability: IndustryCapability,
  modules: ReturnType<typeof useSettingsStore.getState>['modulesEnabled'],
): boolean {
  if (!hasIndustryCapability(industryType, capability)) return false
  if (capability === 'stock_batches' || capability === 'gxp_audit' || capability === 'gs1_scan') {
    return industryType === 'PHARMA' && isOrgModuleEnabled(modules, PHARMA_MODULE_KEY)
  }
  if (capability === 'dense_invoice_grid') {
    return (
      hasIndustryCapability(industryType, 'dense_invoice_grid') &&
      isPharmaErpActive(industryType, modules)
    )
  }
  return true
}

export function isPharmaErpActive(
  industryType: IndustryType,
  modules: ReturnType<typeof useSettingsStore.getState>['modulesEnabled'],
): boolean {
  return (
    industryType === 'PHARMA' &&
    hasIndustryCapability(industryType, 'stock_batches') &&
    isOrgModuleEnabled(modules, PHARMA_MODULE_KEY)
  )
}
