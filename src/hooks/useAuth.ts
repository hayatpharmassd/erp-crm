import { useAuthStore } from '../store/useAuthStore'
import { supabase } from '../lib/supabase'
import { performSignOut } from '../lib/auth/signOut'
import { recordFailedLoginAudit, recordLoginAudit } from '../lib/audit/recordAuthAudit'
import type { AppRole } from '../types'
import { hasMinRole } from '../types'
import { effectiveAppRole } from '../core/custody/custodyAccess'

export function useAuth() {
  const { user, session, profile, role, isLoading } = useAuthStore()
  const effectiveRole = effectiveAppRole(profile, role, session)

  /** Accepts email or unique username (matched server-side to the account email). */
  const signIn = async (identifier: string, password: string) => {
    const trimmed = identifier.trim()
    if (!trimmed) {
      return { data: { user: null, session: null }, error: { message: 'Enter your username or email.' } }
    }
    const { data: resolved, error: rpcErr } = await supabase.rpc('resolve_login_email', { p_identifier: trimmed })
    if (rpcErr) return { data: { user: null, session: null }, error: rpcErr }
    const email = resolved as string | null
    if (!email) {
      return { data: { user: null, session: null }, error: { message: 'Invalid username or password.' } }
    }
    const result = await supabase.auth.signInWithPassword({ email, password })
    if (result.error) {
      void recordFailedLoginAudit(trimmed)
      return result
    }
    if (result.data.user?.id) {
      try {
        await recordLoginAudit(result.data.user.id, {
          method: 'password',
          email_domain: email.includes('@') ? email.split('@')[1] : undefined,
        })
      } catch {
        /* audit must not block login */
      }
    }
    return result
  }

  const signOut = () => performSignOut()

  const can = (minRole: AppRole) => hasMinRole(effectiveRole, minRole)

  return {
    user,
    session,
    profile,
    role,
    effectiveRole,
    isLoading,
    isAuthenticated: !!session,
    signIn,
    signOut,
    can,
  }
}
