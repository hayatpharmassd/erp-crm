import type { LucideIcon } from 'lucide-react'
import { ScanLine } from 'lucide-react'
import { getIndustryProfile } from './registry'
import type { IndustryType } from './types'

export interface IndustrySidebarNavItem {
  label: string
  path: string
  icon: LucideIcon
  module: string
}

const INDUSTRY_NAV_ICONS: Record<string, LucideIcon> = {
  '/pharma/warehouse': ScanLine,
}

export function mergeIndustryNavIntoItems<T extends { path: string }>(
  items: T[],
  industryType: IndustryType,
  toNavItem: (d: IndustrySidebarNavItem) => T,
): T[] {
  const profile = getIndustryProfile(industryType)
  if (!profile.sidebarNav.length) return items

  const out: T[] = []
  for (const item of items) {
    out.push(item)
    for (const d of profile.sidebarNav) {
      if (d.insertAfterPath !== item.path) continue
      out.push(
        toNavItem({
          label: d.label,
          path: d.path,
          icon: INDUSTRY_NAV_ICONS[d.path] ?? ScanLine,
          module: d.module,
        }),
      )
    }
  }
  return out
}
