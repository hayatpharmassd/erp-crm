/** Session-only: cleared when the tab closes; survives normal refresh — keeps PIN lock enforced after reload. */

export const APP_LOCK_USER_ID_STORAGE_KEY = 'wholesale_accounting_app_lock_uid'

export function getPersistedAppLockUserId(): string | null {
  try {
    const v = sessionStorage.getItem(APP_LOCK_USER_ID_STORAGE_KEY)
    return v || null
  } catch {
    return null
  }
}

export function setPersistedAppLockUserId(userId: string) {
  try {
    sessionStorage.setItem(APP_LOCK_USER_ID_STORAGE_KEY, userId)
  } catch {
    /* private mode / quota */
  }
}

export function clearPersistedAppLockUserId() {
  try {
    sessionStorage.removeItem(APP_LOCK_USER_ID_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
