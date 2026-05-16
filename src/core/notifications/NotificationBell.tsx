import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCircle, AlertTriangle, XCircle, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useNotifications } from './useNotifications'

function typeIcon(t: string) {
  if (t === 'success') return <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
  if (t === 'warning') return <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
  if (t === 'error')   return <XCircle className="w-3.5 h-3.5 text-destructive" />
  return <Info className="w-3.5 h-3.5 text-primary" />
}

function timeSince(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1)  return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false)
  const ref             = useRef<HTMLDivElement>(null)
  const navigate        = useNavigate()
  const { notifications, unreadCount, markRead, markAllRead } = useNotifications()

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  function handleClick(n: typeof notifications[0]) {
    if (!n.read) markRead.mutate(n.id)
    if (n.action_url) navigate(n.action_url)
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      <Button
        variant="ghost"
        size="icon"
        className="relative h-8 w-8"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </Button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-border bg-card shadow-lg z-50">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border">
            <span className="text-sm font-semibold">Notifications</span>
            {unreadCount > 0 && (
              <button
                onClick={() => markAllRead.mutate()}
                className="text-xs text-primary hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border">
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">No notifications</p>
            ) : (
              notifications.slice(0, 10).map((n) => (
                <button
                  key={n.id}
                  onClick={() => handleClick(n)}
                  className={cn('w-full text-left px-4 py-3 hover:bg-muted/40 transition-colors', n.read && 'opacity-60')}
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0">{typeIcon(n.type)}</span>
                    <div className="min-w-0">
                      <p className={cn('text-xs text-foreground', !n.read && 'font-semibold')}>{n.title}</p>
                      <p className="text-xs text-muted-foreground mt-0.5 leading-snug">{n.message}</p>
                      <p className="text-[10px] text-muted-foreground/60 mt-1">{timeSince(n.created_at)}</p>
                    </div>
                    {!n.read && <span className="mt-1.5 shrink-0 h-2 w-2 rounded-full bg-primary" />}
                  </div>
                </button>
              ))
            )}
          </div>

          {notifications.length > 10 && (
            <div className="border-t border-border px-4 py-2 text-center">
              <span className="text-xs text-muted-foreground">Showing 10 of {notifications.length}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
