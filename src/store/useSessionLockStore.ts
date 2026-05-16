import { create } from 'zustand'
import { clearPersistedAppLockUserId, setPersistedAppLockUserId } from '../lib/appLockStorage'

interface SessionLockState {
  locked: boolean
  lock: (userId: string) => void
  unlock: () => void
}

/** Full-screen PIN lock while the auth session stays active (manual lock or idle). */
export const useSessionLockStore = create<SessionLockState>((set) => ({
  locked: false,
  lock: (userId) => {
    if (!userId) return
    setPersistedAppLockUserId(userId)
    set({ locked: true })
  },
  unlock: () => {
    clearPersistedAppLockUserId()
    set({ locked: false })
  },
}))
