/** Optional short cue on PIN unlock — enabled per device via Profile (localStorage). */

export const APP_UNLOCK_SOUND_STORAGE_KEY = 'wholesale_accounting_app_unlock_sound_enabled'

export function isAppUnlockSoundEnabled(): boolean {
  try {
    return localStorage.getItem(APP_UNLOCK_SOUND_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function setAppUnlockSoundEnabled(enabled: boolean) {
  try {
    if (enabled) localStorage.setItem(APP_UNLOCK_SOUND_STORAGE_KEY, '1')
    else localStorage.removeItem(APP_UNLOCK_SOUND_STORAGE_KEY)
  } catch {
    /* ignore */
  }
}

function getAudioContextClass(): (typeof AudioContext) | null {
  if (typeof window === 'undefined') return null
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ?? null
}

let sharedUnlockCtx: AudioContext | null = null

function getSharedUnlockContext(): AudioContext | null {
  const Ctor = getAudioContextClass()
  if (!Ctor) return null
  if (!sharedUnlockCtx) sharedUnlockCtx = new Ctor()
  return sharedUnlockCtx
}

/** Prime audio on user gesture path (unlock submit tick) — call before awaiting network. */
export function resumeAudioIfNeeded(): void {
  if (!isAppUnlockSoundEnabled()) return
  try {
    const ctx = getSharedUnlockContext()
    if (ctx?.state === 'suspended') void ctx.resume()
  } catch {
    /* ignore */
  }
}

/** Pleasant two-tone chime (~150ms total). */
export function playAppUnlockSound(): void {
  if (!isAppUnlockSoundEnabled()) return
  const ctx = getSharedUnlockContext()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') void ctx.resume()

    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'sine'
    o.connect(g)
    g.connect(ctx.destination)

    const now = ctx.currentTime
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.07, now + 0.02)

    o.frequency.setValueAtTime(783.99, now) /* G5 */
    o.frequency.exponentialRampToValueAtTime(1046.5, now + 0.07) /* C6 */

    o.start(now)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
    o.stop(now + 0.17)
  } catch {
    /* autoplay policy / unsupported */
  }
}
