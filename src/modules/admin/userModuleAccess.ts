import type { ModulesEnabled } from '../../store/useSettingsStore'
import { isOrgModuleEnabled } from './moduleConfig'
import { LEAF_MODULE_KEYS, type LeafModuleKey } from './moduleConfig'
import type { Json } from '../../types/database'

/** Per-user module allowlist stored on profiles.modules_access */
export interface UserModulesAccess {
  restricted?: boolean
  [key: string]: boolean | undefined
}

export function parseUserModulesAccess(raw: Json | null | undefined): UserModulesAccess | null {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.restricted !== true) return null
  const out: UserModulesAccess = { restricted: true }
  for (const key of LEAF_MODULE_KEYS) {
    if (typeof o[key] === 'boolean') {
      out[key] = o[key] as boolean
    }
  }
  return out
}

export function isUserModulesRestricted(access: UserModulesAccess | null | undefined): boolean {
  return access?.restricted === true
}

/** Build JSON for profiles.modules_access column. Pass null to clear restrictions. */
export function serializeUserModulesAccess(
  restricted: boolean,
  draft: Record<string, boolean>,
): Json | null {
  if (!restricted) return null
  const payload: UserModulesAccess = { restricted: true }
  for (const key of LEAF_MODULE_KEYS) {
    payload[key] = draft[key] === true
  }
  return payload as unknown as Json
}

export function mergeUserModulesDraft(access: UserModulesAccess | null | undefined): Record<string, boolean> {
  const draft: Record<string, boolean> = {}
  for (const key of LEAF_MODULE_KEYS) {
    draft[key] = access?.[key] === true
  }
  return draft
}

export function countAllowedUserModules(access: UserModulesAccess | null | undefined): number {
  if (!isUserModulesRestricted(access)) return LEAF_MODULE_KEYS.length
  return LEAF_MODULE_KEYS.filter((k) => access![k] === true).length
}

/**
 * Whether the user may see/use a module in the UI.
 * Order: role → org domain/module toggle → per-user allowlist (admins bypass user allowlist).
 */
export function canAccessModule(opts: {
  module: LeafModuleKey | string
  orgModules: ModulesEnabled | null
  userAccess: UserModulesAccess | null
  roleAllowed: boolean
  isAdmin?: boolean
}): boolean {
  const { module, orgModules, userAccess, roleAllowed, isAdmin } = opts
  if (!roleAllowed) return false
  if (!isOrgModuleEnabled(orgModules, module)) return false
  if (isAdmin) return true
  if (!isUserModulesRestricted(userAccess)) return true
  return userAccess![module] === true
}

export function userAccessSummary(
  access: UserModulesAccess | null | undefined,
  isAdmin: boolean,
): string {
  if (isAdmin) return 'Full (admin)'
  if (!isUserModulesRestricted(access)) return 'All org modules'
  const n = countAllowedUserModules(access)
  return `${n} module${n === 1 ? '' : 's'}`
}
