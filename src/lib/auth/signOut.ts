import { supabase } from '../supabase'
import { queryClient } from '../queryClient'
import { recordLogoutAudit } from '../audit/recordAuthAudit'
import { useAuthStore } from '../../store/useAuthStore'

const LOGOUT_AUDIT_BUDGET_MS = 400

/**
 * Fast sign-out: clear client state immediately, end session locally, revoke in background.
 * Logout audit uses cached geo only and is capped so it never blocks the UI.
 */
export async function performSignOut(): Promise<void> {
  const uid = useAuthStore.getState().user?.id

  if (uid) {
    void Promise.race([
      recordLogoutAudit(uid),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, LOGOUT_AUDIT_BUDGET_MS)
      }),
    ])
  }

  queryClient.clear()

  try {
    await supabase.auth.signOut({ scope: 'local' })
  } catch (err) {
    console.error('[auth] local signOut failed', err)
    useAuthStore.getState().reset()
  }

  void supabase.auth.signOut().catch(() => {
    /* best-effort server revoke */
  })
}
