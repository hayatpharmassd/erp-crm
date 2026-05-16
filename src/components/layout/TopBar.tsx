import { useState } from 'react'
import { Menu, LogOut, Lock, Search } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useAuth } from '../../hooks/useAuth'
import { useSessionLockStore } from '../../store/useSessionLockStore'
import { useCommandPaletteStore } from '../../store/useCommandPaletteStore'
import { resolveAppRoute } from '@/lib/appRoutes'
import { ERP_BORDER } from '@/lib/erpTheme'
import ForexRateWidget from '../../core/forex/ForexRateWidget'
import NotificationBell from '../../core/notifications/NotificationBell'
import { useCustodyBalance } from '../../core/custody/useCustodyBalance'
import { formatUSD, formatSSP } from '../../lib/utils'

interface Props {
  onMenuClick: () => void
}

function CashInHandWidget() {
  const { user, role } = useAuth()
  const needsBalance = role === 'wholesale_manager' || role === 'accounting_assistant'
  const { usd, ssp, isLoading } = useCustodyBalance(needsBalance ? user?.id : undefined)

  if (!needsBalance || isLoading) return null

  return (
    <div
      className="hidden md:flex items-center gap-2 rounded-md border bg-white px-2.5 py-1 text-xs"
      style={{ borderColor: ERP_BORDER }}
    >
      <span className="font-medium text-[#6B7280]">Cash</span>
      <span className="font-mono font-semibold tabular-nums text-[#1F2937]">{formatUSD(usd)}</span>
      {ssp > 0 && (
        <span className="font-mono font-semibold tabular-nums text-[#1F2937]">{formatSSP(ssp)}</span>
      )}
    </div>
  )
}

export default function TopBar({ onMenuClick }: Props) {
  const { signOut, profile, user } = useAuth()
  const location = useLocation()
  const routeMeta = resolveAppRoute(location.pathname)
  const [signingOut, setSigningOut] = useState(false)

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
    }
  }

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })

  return (
    <TooltipProvider delayDuration={0}>
      <header
        className="no-print erp-chrome flex h-14 shrink-0 items-stretch border-b px-3 sm:px-5"
        style={{ borderColor: ERP_BORDER }}
      >
        <div
          className="flex shrink-0 items-center gap-2 sm:gap-3 border-r pr-3 sm:pr-4"
          style={{ borderColor: ERP_BORDER }}
        >
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden h-8 w-8 text-[#1F2937]"
            onClick={onMenuClick}
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </Button>
          <span className="hidden sm:inline text-xs font-medium tabular-nums text-[#6B7280] whitespace-nowrap">
            {today}
          </span>
          <span className="sm:hidden text-[10px] font-medium tabular-nums text-[#6B7280]">
            {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </span>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-center px-2 sm:px-4">
          {routeMeta ? (
            <div className="mx-auto max-w-md truncate text-center">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[#6B7280]">{routeMeta.section}</p>
              <p className="truncate text-sm font-semibold leading-tight text-[#1F2937]">{routeMeta.title}</p>
            </div>
          ) : null}
        </div>

        <div
          className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2 border-l pl-3 sm:pl-4 flex-wrap"
          style={{ borderColor: ERP_BORDER }}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 text-[#1F2937]"
                type="button"
                aria-label="Open command palette"
                onClick={() => useCommandPaletteStore.getState().setOpen(true)}
              >
                <Search className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-[220px]">
              Search pages (⌘K or Ctrl+K)
            </TooltipContent>
          </Tooltip>

          <div
            className="hidden sm:flex items-center rounded-md border bg-white px-2.5 py-1"
            style={{ borderColor: ERP_BORDER }}
          >
            <ForexRateWidget />
          </div>

          <CashInHandWidget />
          <NotificationBell />

          {profile?.app_lock_enabled ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-[#1F2937]"
                  type="button"
                  onClick={() => {
                    if (user?.id) useSessionLockStore.getState().lock(user.id)
                  }}
                  aria-label="Lock screen"
                >
                  <Lock className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Lock screen</TooltipContent>
            </Tooltip>
          ) : null}

          <div
            className="hidden lg:flex flex-col items-end justify-center pl-2 border-l min-w-0 max-w-[160px]"
            style={{ borderColor: ERP_BORDER }}
          >
            <span className="text-xs font-medium truncate text-[#1F2937] w-full text-right">
              {profile?.full_name || profile?.email}
            </span>
            <span className="text-[10px] text-[#6B7280] truncate w-full text-right capitalize">
              {profile?.app_role?.replace(/_/g, ' ')}
            </span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 text-xs text-[#6B7280] hover:text-[#1F2937]"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{signingOut ? 'Signing out…' : 'Sign out'}</span>
          </Button>
        </div>
      </header>
    </TooltipProvider>
  )
}
