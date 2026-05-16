import type { ModulesEnabled } from '@/store/useSettingsStore'
import { isOrgModuleEnabled } from '@/modules/admin/moduleConfig'
import {
  DEFAULT_INDUSTRY_TYPE,
  INDUSTRY_TYPES,
  type IndustryType,
} from './types'

const LEGACY_PROFILE_MAP: Record<string, IndustryType> = {
  pharma: 'PHARMA',
  PHARMA: 'PHARMA',
  fmcg: 'FMCG',
  FMCG: 'FMCG',
  industrial: 'INDUSTRIAL',
  INDUSTRIAL: 'INDUSTRIAL',
  wholesale: 'WHOLESALE',
  WHOLESALE: 'WHOLESALE',
}

export function isIndustryType(value: unknown): value is IndustryType {
  return typeof value === 'string' && (INDUSTRY_TYPES as string[]).includes(value)
}

export function normalizeIndustryType(value: unknown): IndustryType | null {
  if (isIndustryType(value)) return value
  if (typeof value === 'string') {
    const mapped = LEGACY_PROFILE_MAP[value.trim()]
    if (mapped) return mapped
  }
  return null
}

/** Resolve business mode from DB column, modules JSON, or legacy hints. */
export function resolveIndustryType(
  modules: ModulesEnabled | null | undefined,
  columnValue?: string | null,
): IndustryType {
  const fromColumn = normalizeIndustryType(columnValue)
  if (fromColumn) return fromColumn

  const fromModules = normalizeIndustryType(modules?.industry_type)
  if (fromModules) return fromModules

  const legacy = normalizeIndustryType(modules?.industry_profile)
  if (legacy) return legacy

  if (isOrgModuleEnabled(modules, 'pharma_erp')) return 'PHARMA'

  return DEFAULT_INDUSTRY_TYPE
}
