import { create } from 'zustand'
import type { User, Session } from '@supabase/supabase-js'
import type { Profile, AppRole } from '../types'
import { useSessionLockStore } from './useSessionLockStore'

interface AuthState {
  user: User | null
  session: Session | null
  profile: Profile | null
  role: AppRole | null
  isLoading: boolean

  setSession: (session: Session | null) => void
  setProfile: (profile: Profile | null) => void
  setLoading: (loading: boolean) => void
  reset: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  session: null,
  profile: null,
  role: null,
  isLoading: true,

  setSession: (session) =>
    set({ session, user: session?.user ?? null }),

  setProfile: (profile) =>
    set({ profile, role: profile?.app_role ?? null }),

  setLoading: (isLoading) => set({ isLoading }),

  reset: () => {
    useSessionLockStore.getState().unlock()
    set({ user: null, session: null, profile: null, role: null, isLoading: false })
  },
}))
