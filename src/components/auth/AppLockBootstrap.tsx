import { useEffect, useLayoutEffect } from 'react'
import { useShallow } from 'zustand/shallow'
import { useAuthStore } from '../../store/useAuthStore'
import { useSessionLockStore } from '../../store/useSessionLockStore'
import {
  clearPersistedAppLockUserId,
  getPersistedAppLockUserId,
} from '../../lib/appLockStorage'

/**
 * Re-apply persisted lock once auth/profile are known (refresh / tab restore), clear stale keys,
 * and block the SPA while session is restoring so routes cannot flash through.
 */
export default function AppLockBootstrap({ children }: { children: React.ReactNode }) {
  const session = useAuthStore((s) => s.session)
  const profile = useAuthStore((s) => s.profile)
  const isLoading = useAuthStore((s) => s.isLoading)
  const { lock, unlock, locked } = useSessionLockStore(
    useShallow((s) => ({
      locked: s.locked,
      lock: s.lock,
      unlock: s.unlock,
    })),
  )

  const persistedUid = getPersistedAppLockUserId()

  useLayoutEffect(() => {
    const p = getPersistedAppLockUserId()
    if (!p) return

    if (!session?.user) return

    if (session.user.id !== p) {
      clearPersistedAppLockUserId()
      unlock()
      return
    }

    if (!isLoading && profile === null) {
      clearPersistedAppLockUserId()
      unlock()
      return
    }

    if (profile && !profile.app_lock_enabled) {
      clearPersistedAppLockUserId()
      unlock()
      return
    }

    if (profile?.app_lock_enabled) {
      lock(session.user.id)
    }
  }, [session?.user, session?.user?.id, profile, isLoading, lock, unlock, locked])

  useEffect(() => {
    if (!isLoading && !session?.user && getPersistedAppLockUserId()) {
      clearPersistedAppLockUserId()
      unlock()
    }
  }, [isLoading, session?.user, unlock])

  const showBlocking =
    !!persistedUid &&
    ((isLoading && !session?.user) ||
      (!!session?.user?.id &&
        session.user.id === persistedUid &&
        profile === null &&
        isLoading))

  return (
    <>
      {children}
      {showBlocking ? (
        <div
          className="fixed inset-0 z-[10040] flex items-center justify-center bg-background/98 backdrop-blur-sm"
          aria-busy="true"
          aria-label="Loading secured session"
          data-app-pin-locked={locked || undefined}
        >
          <p className="text-sm text-muted-foreground">Loading secure session…</p>
        </div>
      ) : null}
    </>
  )
}
