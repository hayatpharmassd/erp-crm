import { useState, useEffect } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/useAuthStore'
import { useDarkMode } from '../hooks/useDarkMode'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { cn, getErrorMessage } from '../lib/utils'
import { isAppUnlockSoundEnabled, setAppUnlockSoundEnabled } from '../lib/appUnlockSound'
import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import MyPayslipsPanel from '../modules/payroll/MyPayslipsPanel'
import { PayrollLinkageDiagnosticsPanel } from '../modules/payroll/PayrollLinkageDiagnosticsPanel'
import MyTimeOffPanel from '../modules/hr/leave/MyTimeOffPanel'
import AdvanceRequestPanel from '../modules/hr/wellness/AdvanceRequestPanel'
import type { Profile } from '../types'

/** Subtle card chrome for profile sections: soft wash + tinted left edge. */
function profileSectionCardClass(accent: 'sky' | 'emerald') {
  return cn(
    'rounded-xl border border-border/90 p-5 mb-5 shadow-sm overflow-hidden',
    accent === 'sky' &&
      'border-l-[3px] border-l-sky-400/45 bg-gradient-to-br from-sky-50/80 via-card to-card dark:border-l-sky-500/35 dark:from-sky-950/25 dark:via-card',
    accent === 'emerald' &&
      'border-l-[3px] border-l-emerald-400/40 bg-gradient-to-br from-emerald-50/75 via-card to-card dark:border-l-emerald-500/30 dark:from-emerald-950/22 dark:via-card',
  )
}

const PROFILE_AUTH_SELECT =
  'id, email, full_name, app_role, status, status_note, department, created_at, updated_at, username, app_lock_enabled, expo_push_token' as const

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/

export default function ProfilePage() {
  const { profile, user } = useAuthStore()
  const { dark, toggle } = useDarkMode()

  const [username, setUsername] = useState(profile?.username ?? '')
  const [usernameSaved, setUsernameSaved] = useState(false)
  const [usernamePending, setUsernamePending] = useState(false)
  const [usernameError, setUsernameError] = useState<string | null>(null)

  const [fullName, setFullName]     = useState(profile?.full_name ?? '')
  const [nameSaved, setNameSaved]   = useState(false)
  const [namePending, setNamePending] = useState(false)
  const [nameError, setNameError]   = useState<string | null>(null)

  const [newPw, setNewPw]       = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [pwSaved, setPwSaved]   = useState(false)
  const [pwPending, setPwPending] = useState(false)
  const [pwError, setPwError]   = useState<string | null>(null)

  const [pinNew, setPinNew] = useState('')
  const [pinNew2, setPinNew2] = useState('')
  const [pinSetPending, setPinSetPending] = useState(false)
  const [pinSetError, setPinSetError] = useState<string | null>(null)
  const [pinSetOk, setPinSetOk] = useState(false)

  const [pinOld, setPinOld] = useState('')
  const [pinChange, setPinChange] = useState('')
  const [pinChange2, setPinChange2] = useState('')
  const [pinChangePending, setPinChangePending] = useState(false)
  const [pinChangeError, setPinChangeError] = useState<string | null>(null)
  const [pinChangeOk, setPinChangeOk] = useState(false)

  const [pinClear, setPinClear] = useState('')
  const [pinClearPending, setPinClearPending] = useState(false)
  const [pinClearError, setPinClearError] = useState<string | null>(null)
  const [pinClearOk, setPinClearOk] = useState(false)
  const [unlockSoundEnabled, setUnlockSoundEnabled] = useState(() => isAppUnlockSoundEnabled())

  const [expoPushToken, setExpoPushToken] = useState(profile?.expo_push_token ?? '')
  const [expoPushSaved, setExpoPushSaved] = useState(false)
  const [expoPushPending, setExpoPushPending] = useState(false)
  const [expoPushError, setExpoPushError] = useState<string | null>(null)

  // Sync from server only when these *values* change — not when `profile` object identity
  // changes (Zustand replaces the whole object on refresh), or in-progress edits get wiped.
  useEffect(() => {
    queueMicrotask(() => {
      setFullName(profile?.full_name ?? '')
    })
  }, [profile?.full_name, profile?.id])

  useEffect(() => {
    queueMicrotask(() => {
      setUsername(profile?.username ?? '')
    })
  }, [profile?.username, profile?.id])

  useEffect(() => {
    queueMicrotask(() => setExpoPushToken(profile?.expo_push_token ?? ''))
  }, [profile?.expo_push_token, profile?.id])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.hash !== '#payroll-linkage') return
    const t = window.setTimeout(() => {
      document.getElementById('payroll-linkage')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 150)
    return () => window.clearTimeout(t)
  }, [])

  async function refreshAuthProfile() {
    const uid = user?.id
    if (!uid) return
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_AUTH_SELECT)
      .eq('id', uid)
      .single()
    if (!error && data) useAuthStore.getState().setProfile(data as Profile)
  }

  async function saveExpoPushToken() {
    const uid = user?.id
    if (!uid) return
    setExpoPushError(null)
    setExpoPushSaved(false)
    setExpoPushPending(true)
    try {
      const t = expoPushToken.trim()
      const { error } = await supabase.from('profiles').update({ expo_push_token: t || null }).eq('id', uid)
      if (error) throw error
      setExpoPushSaved(true)
      setTimeout(() => setExpoPushSaved(false), 2500)
      await refreshAuthProfile()
      toast.success(t ? 'Push token saved for HIFE fulfillment alerts.' : 'Push token cleared.')
    } catch (e) {
      setExpoPushError(getErrorMessage(e))
    } finally {
      setExpoPushPending(false)
    }
  }

  async function saveUsername() {
    const t = username.trim()
    if (t && !USERNAME_RE.test(t)) {
      setUsernameError('Username must be 3–32 characters: letters, numbers, and . _ - only.')
      return
    }
    if (t === (profile?.username ?? '')) {
      setUsernameError(null)
      return
    }
    setUsernamePending(true)
    setUsernameError(null)
    try {
      const { error } = await supabase.rpc('set_my_username', { p_username: t })
      if (error) {
        if (error.code === '23505') {
          setUsernameError('That username is already taken.')
        } else if (error.code === '23514') {
          setUsernameError(error.message || 'Invalid username format.')
        } else {
          setUsernameError(getErrorMessage(error))
        }
        return
      }
      await refreshAuthProfile()
      const p = useAuthStore.getState().profile
      if (p && (p.username ?? '') !== (t || '')) {
        useAuthStore.getState().setProfile({ ...p, username: t || null } as Profile)
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      setUsernameSaved(true)
      toast.success('Username saved.')
      setTimeout(() => setUsernameSaved(false), 2000)
    } catch (e) {
      setUsernameError(getErrorMessage(e))
    } finally {
      setUsernamePending(false)
    }
  }

  async function saveName() {
    if (!fullName.trim()) return
    setNamePending(true)
    setNameError(null)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ full_name: fullName.trim() })
        .eq('id', user!.id)
      if (error) throw error
      await refreshAuthProfile()
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      setNameSaved(true)
      toast.success('Name saved.')
      setTimeout(() => setNameSaved(false), 2000)
    } catch (e) {
      setNameError(getErrorMessage(e))
    } finally {
      setNamePending(false)
    }
  }

  async function changePassword() {
    if (!newPw) { setPwError('Enter a new password.'); return }
    if (newPw.length < 6) { setPwError('Password must be at least 6 characters.'); return }
    if (newPw !== confirmPw) { setPwError('Passwords do not match.'); return }
    setPwPending(true)
    setPwError(null)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPw })
      if (error) throw error
      setPwSaved(true)
      toast.success('Password updated.')
      setNewPw(''); setConfirmPw('')
      setTimeout(() => setPwSaved(false), 2000)
    } catch (e) {
      setPwError(getErrorMessage(e))
    } finally {
      setPwPending(false)
    }
  }

  async function setFirstPin() {
    setPinSetError(null)
    setPinSetOk(false)
    if (profile?.app_lock_enabled) {
      setPinSetError('PIN is already set. Use Change PIN below.')
      return
    }
    if (pinNew !== pinNew2) {
      setPinSetError('PINs do not match.')
      return
    }
    if (!/^\d{4,12}$/.test(pinNew)) {
      setPinSetError('PIN must be 4–12 digits.')
      return
    }
    setPinSetPending(true)
    try {
      const { error } = await supabase.rpc('set_app_lock_pin', { p_pin: pinNew })
      if (error) throw error
      setPinNew('')
      setPinNew2('')
      setPinSetOk(true)
      setTimeout(() => setPinSetOk(false), 2000)
      await refreshAuthProfile()
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      toast.success('App lock PIN enabled.')
    } catch (e) {
      setPinSetError(getErrorMessage(e))
    } finally {
      setPinSetPending(false)
    }
  }

  async function submitPinChange() {
    setPinChangeError(null)
    setPinChangeOk(false)
    if (pinChange !== pinChange2) {
      setPinChangeError('New PINs do not match.')
      return
    }
    if (!/^\d{4,12}$/.test(pinOld) || !/^\d{4,12}$/.test(pinChange)) {
      setPinChangeError('PINs must be 4–12 digits.')
      return
    }
    setPinChangePending(true)
    try {
      const { error } = await supabase.rpc('change_app_lock_pin', {
        p_old_pin: pinOld,
        p_new_pin: pinChange,
      })
      if (error) throw error
      setPinOld('')
      setPinChange('')
      setPinChange2('')
      setPinChangeOk(true)
      setTimeout(() => setPinChangeOk(false), 2000)
      await refreshAuthProfile()
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      toast.success('PIN changed.')
    } catch (e) {
      setPinChangeError(getErrorMessage(e))
    } finally {
      setPinChangePending(false)
    }
  }

  async function submitClearPin() {
    setPinClearError(null)
    setPinClearOk(false)
    if (!/^\d{4,12}$/.test(pinClear)) {
      setPinClearError('Enter your current PIN (4–12 digits).')
      return
    }
    setPinClearPending(true)
    try {
      const { error } = await supabase.rpc('clear_app_lock_pin', { p_current_pin: pinClear })
      if (error) throw error
      setPinClear('')
      setPinClearOk(true)
      setTimeout(() => setPinClearOk(false), 2000)
      await refreshAuthProfile()
      queryClient.invalidateQueries({ queryKey: queryKeys.profiles.all() })
      toast.success('App lock disabled.')
    } catch (e) {
      setPinClearError(getErrorMessage(e))
    } finally {
      setPinClearPending(false)
    }
  }

  return (
    <div className="max-w-lg">
      <h1 className="text-2xl font-semibold tracking-tight mb-6">Profile</h1>

      {/* Account Information */}
      <div className={profileSectionCardClass('sky')}>
        <h2 className="text-sm font-semibold mb-4">Account Information</h2>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input type="email" value={user?.email ?? ''} disabled className="bg-muted/50 text-muted-foreground cursor-not-allowed" />
          </div>
          <div className="space-y-1.5">
            <Label>Username</Label>
            <Input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Optional — sign in with username instead of email"
            />
            <p className="text-xs text-muted-foreground">
              3–32 characters: letters, numbers, and . _ — then click Save username.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button type="button" variant="secondary" onClick={saveUsername} disabled={usernamePending}>
              {usernamePending ? 'Saving…' : 'Save username'}
            </Button>
            {usernameSaved && <span className="text-sm text-emerald-600">Saved!</span>}
            {usernameError && <span className="text-sm text-destructive">{usernameError}</span>}
          </div>
          <div className="space-y-1.5">
            <Label>Full Name</Label>
            <Input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your full name"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Input
              type="text"
              value={profile?.app_role?.replace(/_/g, ' ') ?? ''}
              disabled
              className="bg-muted/50 text-muted-foreground cursor-not-allowed capitalize"
            />
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={saveName} disabled={namePending}>
              {namePending ? 'Saving…' : 'Save Name'}
            </Button>
            {nameSaved && <span className="text-sm text-emerald-600">Saved!</span>}
            {nameError && <span className="text-sm text-destructive">{nameError}</span>}
          </div>
        </div>
      </div>

      {/* Expense claims */}
      <div className={profileSectionCardClass('sky')}>
        <h2 className="text-sm font-semibold mb-2">Expense claims</h2>
        <p className="text-xs text-muted-foreground mb-3">
          Submit a reimbursement claim for approval. You do not choose the payment account — that is set when the claim is approved and paid.
        </p>
        <Button type="button" variant="secondary" size="sm" asChild>
          <Link to="/expenses">
            <FileText className="w-4 h-4 mr-1.5" />
            Submit or view claims
          </Link>
        </Button>
      </div>

      <MyTimeOffPanel profileId={profile?.id} />

      <AdvanceRequestPanel profileId={profile?.id} />

      {/* Payroll ↔ login (CRM / payslips) */}
      <div id="payroll-linkage" className={profileSectionCardClass('emerald')}>
        <h2 className="text-sm font-semibold mb-1">Payroll &amp; CRM linkage</h2>
        <p className="text-xs text-muted-foreground mb-4">
          Your marketing or sales dashboards need an HR employee row with{' '}
          <code className="text-[10px]">profile_id</code> set to this account. Payslips can match by linked profile or the
          same email on the payroll row until HR completes the profile link.
        </p>
        <PayrollLinkageDiagnosticsPanel profileId={profile?.id} showProfileLink />
      </div>

      {/* My payslips */}
      <div className={profileSectionCardClass('emerald')}>
        <h2 className="text-sm font-semibold mb-4">My payslips</h2>
        <MyPayslipsPanel />
      </div>

      <div className={profileSectionCardClass('sky')}>
        <h2 className="text-sm font-semibold mb-1">Mobile push (HIFE fulfillment)</h2>
        <p className="text-xs text-muted-foreground mb-3">
          Sales Reps assigned to pharmacies may paste their Expo Push token here to receive blind fulfillment
          pings (pharmacy name + quantity only).
        </p>
        <div className="space-y-1.5 mb-3">
          <Label htmlFor="expo-push">Expo push token</Label>
          <Input
            id="expo-push"
            className="font-mono text-xs"
            value={expoPushToken}
            onChange={(e) => setExpoPushToken(e.target.value)}
            placeholder="ExponentPushToken[…]"
            autoComplete="off"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" size="sm" onClick={saveExpoPushToken} disabled={expoPushPending}>
            {expoPushPending ? 'Saving…' : 'Save token'}
          </Button>
          {expoPushSaved && <span className="text-sm text-emerald-600">Saved.</span>}
          {expoPushError && <span className="text-sm text-destructive">{expoPushError}</span>}
        </div>
      </div>

      {/* Appearance */}
      <div className={profileSectionCardClass('emerald')}>
        <h2 className="text-sm font-semibold mb-4">Appearance</h2>
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium">Dark Mode</p>
            <p className="text-xs text-muted-foreground mt-0.5">{dark ? 'Dark theme active' : 'Light theme active'}</p>
          </div>
          <Switch checked={dark} onCheckedChange={toggle} />
        </div>
      </div>

      {/* App screen lock (PIN) */}
      <div className={profileSectionCardClass('sky')}>
        <h2 className="text-sm font-semibold mb-1">App screen lock</h2>
        <p className="text-xs text-muted-foreground mb-4">
          {profile?.app_lock_enabled
            ? 'Idle lock and manual lock from the header are enabled. Your session stays signed in until you sign out.'
            : 'Set a PIN to lock the screen after idle time or from the header. Your Supabase session is not ended.'}
        </p>

        {!profile?.app_lock_enabled ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>New PIN</Label>
              <Input
                inputMode="numeric"
                type="password"
                autoComplete="new-password"
                value={pinNew}
                onChange={(e) => setPinNew(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="4–12 digits"
                className="font-mono tracking-widest"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Confirm PIN</Label>
              <Input
                inputMode="numeric"
                type="password"
                autoComplete="new-password"
                value={pinNew2}
                onChange={(e) => setPinNew2(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="Repeat PIN"
                className="font-mono tracking-widest"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={setFirstPin} disabled={pinSetPending}>
                {pinSetPending ? 'Saving…' : 'Set PIN'}
              </Button>
              {pinSetOk && <span className="text-sm text-emerald-600">PIN saved.</span>}
              {pinSetError && <span className="text-sm text-destructive">{pinSetError}</span>}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="space-y-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Change PIN</p>
              <div className="space-y-1.5">
                <Label>Current PIN</Label>
                <Input
                  inputMode="numeric"
                  type="password"
                  value={pinOld}
                  onChange={(e) => setPinOld(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="font-mono tracking-widest"
                />
              </div>
              <div className="space-y-1.5">
                <Label>New PIN</Label>
                <Input
                  inputMode="numeric"
                  type="password"
                  value={pinChange}
                  onChange={(e) => setPinChange(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="font-mono tracking-widest"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Confirm new PIN</Label>
                <Input
                  inputMode="numeric"
                  type="password"
                  value={pinChange2}
                  onChange={(e) => setPinChange2(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="font-mono tracking-widest"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" onClick={submitPinChange} disabled={pinChangePending}>
                  {pinChangePending ? 'Updating…' : 'Update PIN'}
                </Button>
                {pinChangeOk && <span className="text-sm text-emerald-600">PIN updated.</span>}
                {pinChangeError && <span className="text-sm text-destructive">{pinChangeError}</span>}
              </div>
            </div>
            <div className="border-t border-border pt-4 space-y-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Remove PIN</p>
              <div className="space-y-1.5">
                <Label>Current PIN</Label>
                <Input
                  inputMode="numeric"
                  type="password"
                  value={pinClear}
                  onChange={(e) => setPinClear(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  className="font-mono tracking-widest"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" onClick={submitClearPin} disabled={pinClearPending}>
                  {pinClearPending ? 'Removing…' : 'Remove PIN & disable lock'}
                </Button>
                {pinClearOk && <span className="text-sm text-emerald-600">PIN removed.</span>}
                {pinClearError && <span className="text-sm text-destructive">{pinClearError}</span>}
              </div>
            </div>
            <div className="border-t border-border pt-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">Unlock sound</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Short chime on this device when you unlock the screen (desktop browsers).
                  </p>
                </div>
                <Switch
                  checked={unlockSoundEnabled}
                  onCheckedChange={(v) => {
                    setAppUnlockSoundEnabled(v)
                    setUnlockSoundEnabled(v)
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Change Password */}
      <div className={cn(profileSectionCardClass('emerald'), 'mb-0')}>
        <h2 className="text-sm font-semibold mb-4">Change Password</h2>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>New Password</Label>
            <Input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="Min. 6 characters"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Confirm New Password</Label>
            <Input
              type="password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Repeat new password"
            />
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={changePassword} disabled={pwPending}>
              {pwPending ? 'Updating…' : 'Update Password'}
            </Button>
            {pwSaved && <span className="text-sm text-emerald-600">Password updated!</span>}
            {pwError && <span className="text-sm text-destructive">{pwError}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}
