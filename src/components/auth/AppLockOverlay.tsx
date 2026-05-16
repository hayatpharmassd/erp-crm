import { useState, useCallback, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/useAuthStore'
import { useSessionLockStore } from '../../store/useSessionLockStore'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { getErrorMessage } from '../../lib/utils'
import { playAppUnlockSound, resumeAudioIfNeeded } from '../../lib/appUnlockSound'

export default function AppLockOverlay() {
  const session = useAuthStore((s) => s.session)
  const locked = useSessionLockStore((s) => s.locked)
  const unlockStore = useSessionLockStore((s) => s.unlock)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const submitGuard = useRef(false)

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault()
      if (!session || !locked || submitGuard.current) return
      setErr(null)
      if (pin.length < 4) {
        setErr('PIN must be at least 4 digits.')
        return
      }
      submitGuard.current = true
      setPending(true)
      resumeAudioIfNeeded()
      try {
        const { data, error } = await supabase.rpc('verify_app_lock_pin', { p_pin: pin })
        if (error) throw error
        if (data !== true) {
          setErr('Incorrect PIN.')
          return
        }
        setPin('')
        window.dispatchEvent(new CustomEvent('app:bump-activity'))
        playAppUnlockSound()
        unlockStore()
      } catch (e) {
        setErr(getErrorMessage(e))
      } finally {
        setPending(false)
        submitGuard.current = false
      }
    },
    [session, locked, pin, unlockStore],
  )

  if (!session || !locked) return null

  return (
    <div className="fixed inset-0 z-[10050] flex items-center justify-center bg-background/95 p-4 backdrop-blur-sm">
      <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-card p-6 shadow-lg">
        <h2 className="text-lg font-semibold tracking-tight">Screen locked</h2>
        <p className="text-sm text-muted-foreground">Enter your app PIN to continue. Your session stays signed in.</p>
        <Input
          type="password"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="PIN"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 12))}
          className="text-center font-mono text-lg tracking-widest"
          autoFocus
        />
        {err ? <p className="text-sm text-destructive">{err}</p> : null}
        <Button type="submit" className="w-full" disabled={pending || pin.length < 4}>
          {pending ? 'Checking…' : 'Unlock'}
        </Button>
      </form>
    </div>
  )
}
