import { useEffect, useRef, useState, useCallback } from 'react'
import { RouterProvider } from 'react-router-dom'
import { supabase } from './lib/supabase'
import { performSignOut } from './lib/auth/signOut'
import { useAuthStore } from './store/useAuthStore'
import { useSettingsStore, type ModulesEnabled } from './store/useSettingsStore'
import { queryClient } from './lib/queryClient'
import { router } from './router'
import ErrorBoundary from './components/ErrorBoundary'
import HelpShortcutsModal from './components/ui/HelpShortcutsModal'
import AppLockBootstrap from './components/auth/AppLockBootstrap'
import AppLockOverlay from './components/auth/AppLockOverlay'
import { Button } from './components/ui/button'
import { useSessionLockStore } from './store/useSessionLockStore'
import { useCommandPaletteStore } from './store/useCommandPaletteStore'
import type { Profile } from './types'

const APP_LOCK_IDLE_MS = 5 * 60 * 1000 // PIN lock after 5 min idle (session stays active)
const APP_LOCK_CHECK_MS = 10 * 1000 // idle PIN lock check interval — keep modest to avoid starving main thread

const TIMEOUT_MS  = 30 * 60 * 1000  // 30 min
const WARNING_MS  = 25 * 60 * 1000  // 25 min
const CHECK_MS    = 60 * 1000        // 1 min

// Product default: professional light mode only (dark mode rejected).
;(() => {
  document.documentElement.classList.remove('dark')
  localStorage.setItem('theme', 'light')
})()

export default function App() {
  const { setSession, setProfile, setLoading, reset } = useAuthStore()
  const { setModulesEnabled, setExpenseApprovalThreshold } = useSettingsStore()

  const lastActivity = useRef(0)
  const showWarningRef = useRef(false)
  const [showWarning, setShowWarning] = useState(false)
  const [showHelp, setShowHelp]       = useState(false)
  const isAuthed = useRef(false)

  const fetchSystemSettings = useCallback(async () => {
    const { data } = await supabase
      .from('system_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()

    if (data?.modules_enabled) {
      setModulesEnabled(
        data.modules_enabled as ModulesEnabled,
        (data as { industry_type?: string | null }).industry_type,
      )
    }
    if (typeof data?.expense_approval_threshold_usd === 'number') {
      setExpenseApprovalThreshold(data.expense_approval_threshold_usd)
    }
  }, [setModulesEnabled, setExpenseApprovalThreshold])

  const fetchProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select(
        'id, email, full_name, app_role, status, status_note, department, created_at, updated_at, username, app_lock_enabled, modules_access, exclude_from_fuel_payout, fuel_included_in_salary, vehicle_type, field_manager_profile_id',
      )
      .eq('id', userId)
      .single<Profile>()

    if (error) {
      console.error('[auth] profiles fetch failed', error.message, error)
      setProfile(null)
      setLoading(false)
      return
    }

    if (data?.status === 'pending') {
      await supabase.auth.signOut()
      window.location.replace('/pending')
      return
    }
    if (data?.status === 'suspended') {
      await supabase.auth.signOut()
      window.location.replace('/suspended')
      return
    }

    setProfile(data as Profile)
    setLoading(false)
    supabase.auth.refreshSession().then(() => {
      queryClient.invalidateQueries()
    }).catch(() => { /* ignore refresh errors */ })
  }, [setProfile, setLoading])

  // Seed activity clock once after mount (avoids impure Date.now() during render).
  useEffect(() => {
    lastActivity.current = Date.now()
  }, [])

  // Keep ref in sync so the stable interval closure can read the current value
  // without being recreated every time showWarning flips.
  useEffect(() => { showWarningRef.current = showWarning }, [showWarning])

  // Activity tracking — stable callback, no deps that change at runtime
  const resetActivity = useCallback(() => {
    lastActivity.current = Date.now()
    if (showWarningRef.current) setShowWarning(false)
  }, [])

  useEffect(() => {
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    events.forEach((e) => window.addEventListener(e, resetActivity, { passive: true }))
    return () => events.forEach((e) => window.removeEventListener(e, resetActivity))
  }, [resetActivity])

  useEffect(() => {
    const bump = () => {
      lastActivity.current = Date.now()
      if (showWarningRef.current) setShowWarning(false)
    }
    window.addEventListener('app:bump-activity', bump)
    return () => window.removeEventListener('app:bump-activity', bump)
  }, [])

  // Session timeout checker — runs once, never restarted
  useEffect(() => {
    const interval = setInterval(async () => {
      if (!isAuthed.current) return
      const idle = Date.now() - lastActivity.current
      if (idle >= TIMEOUT_MS) {
        setShowWarning(false)
        isAuthed.current = false
        await performSignOut()
        window.location.replace('/login')
      } else if (idle >= WARNING_MS && !showWarningRef.current) {
        setShowWarning(true)
      }
    }, CHECK_MS)
    return () => clearInterval(interval)
  }, [])

  // Idle app lock (PIN) — session remains; overlay blocks UI until PIN verified.
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!isAuthed.current) return
      const { session, profile } = useAuthStore.getState()
      if (!session?.user || !profile?.app_lock_enabled) return
      if (useSessionLockStore.getState().locked) return
      if (Date.now() - lastActivity.current >= APP_LOCK_IDLE_MS) {
        useSessionLockStore.getState().lock(session.user.id)
      }
    }, APP_LOCK_CHECK_MS)
    return () => window.clearInterval(interval)
  }, [])

  // Keyboard shortcuts
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName
      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        useCommandPaletteStore.getState().setOpen(true)
        return
      }

      if (e.key === 'Escape') {
        if (useCommandPaletteStore.getState().open) {
          e.preventDefault()
          useCommandPaletteStore.getState().setOpen(false)
          return
        }
        document.dispatchEvent(new CustomEvent('app:escape'))
        return
      }

      const hasModifier = e.ctrlKey || e.metaKey || e.altKey
      if (hasModifier) return

      if (isInput) return

      if (e.key === 'n') {
        e.preventDefault()
        document.dispatchEvent(new CustomEvent('app:shortcut:new'))
      } else if (e.key === '/') {
        e.preventDefault()
        document.dispatchEvent(new CustomEvent('app:shortcut:search'))
      } else if (e.key === '?') {
        e.preventDefault()
        setShowHelp(true)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  useEffect(() => {
    void fetchSystemSettings()

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      if (session?.user) {
        isAuthed.current = true
        void fetchProfile(session.user.id)
      } else {
        setLoading(false)
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        // TOKEN_REFRESHED fires after our own refreshSession() call — skip re-fetching
        // the profile to prevent an infinite loop (fetchProfile → refreshSession → TOKEN_REFRESHED → fetchProfile …).
        // Queries are already invalidated by the refreshSession().then() above.
        if (event === 'TOKEN_REFRESHED') return
        setSession(session)
        if (session?.user) {
          isAuthed.current = true
          await fetchProfile(session.user.id)
        } else {
          isAuthed.current = false
          reset()
        }
      }
    )

    return () => subscription.unsubscribe()
  }, [fetchProfile, fetchSystemSettings, reset, setLoading, setSession])

  return (
    <ErrorBoundary>
      {showWarning && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[1px]" aria-hidden />
          <div className="relative z-10 w-full max-w-sm rounded-xl border border-amber-500/30 bg-card p-6 text-card-foreground shadow-lg">
            <div className="mb-3 flex items-center gap-3">
              <svg className="h-6 w-6 shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <h2 className="text-base font-semibold">Inactivity warning</h2>
            </div>
            <p className="mb-5 text-sm text-muted-foreground">
              You will be signed out in 5 minutes due to inactivity.
            </p>
            <Button className="w-full" onClick={resetActivity}>
              Stay signed in
            </Button>
          </div>
        </div>
      )}
      <AppLockBootstrap>
        <RouterProvider router={router} />
      </AppLockBootstrap>
      <AppLockOverlay />
      {showHelp && <HelpShortcutsModal onClose={() => setShowHelp(false)} />}
    </ErrorBoundary>
  )
}
