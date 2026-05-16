import { useState, useEffect } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISSED_KEY = 'pwa-install-dismissed'

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
}

function initialIosAndBanner(): { ios: boolean; showBanner: boolean } {
  if (typeof window === 'undefined') return { ios: false, showBanner: false }
  if (isStandalone()) return { ios: false, showBanner: false }
  if (localStorage.getItem(DISMISSED_KEY)) return { ios: false, showBanner: false }
  const iosDevice = isIOS()
  return { ios: iosDevice, showBanner: iosDevice }
}

export default function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [{ ios, showBanner }, setBannerState] = useState(() => initialIosAndBanner())

  useEffect(() => {
    if (isStandalone()) return
    if (localStorage.getItem(DISMISSED_KEY)) return
    if (ios) return

    const handler = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
      setBannerState((s) => ({ ...s, showBanner: true }))
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [ios])

  function dismiss() {
    localStorage.setItem(DISMISSED_KEY, '1')
    setBannerState((s) => ({ ...s, showBanner: false }))
  }

  async function install() {
    if (!deferredPrompt) return
    await deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    if (outcome === 'accepted') setBannerState((s) => ({ ...s, showBanner: false }))
    setDeferredPrompt(null)
  }

  if (!showBanner) return null

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-4 print:hidden">
      <div className="mx-auto max-w-lg rounded-xl border border-blue-200 dark:border-blue-700 bg-white dark:bg-gray-900 shadow-xl px-4 py-3 flex items-start gap-3">
        {/* Icon */}
        <div className="shrink-0 mt-0.5 w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center">
          <span className="text-white font-bold text-sm">W</span>
        </div>

        {/* Message */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Install WholesaleBooks
          </p>
          {ios ? (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Tap the <strong>Share</strong> button then <strong>Add to Home Screen</strong> for faster access.
            </p>
          ) : (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Install on your phone for faster access — works offline too.
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="shrink-0 flex items-center gap-2">
          {!ios && deferredPrompt && (
            <button
              onClick={install}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Install
            </button>
          )}
          <button
            onClick={dismiss}
            aria-label="Dismiss"
            className="rounded-lg p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
