import { ShieldAlert } from 'lucide-react'
import { erpCardCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'

interface Props {
  message: string
  className?: string
  onDismiss?: () => void
}

/** Regulatory hard stop — coral accent, light card only. */
export default function RegulatoryHardStopAlert({ message, className, onDismiss }: Props) {
  return (
    <div
      role="alert"
      className={cn(
        erpCardCls,
        'border-l-4 border-l-[#F06292] text-left p-4 flex gap-3 items-start',
        className,
      )}
      style={{ borderColor: '#E0E3E6', borderLeftColor: '#F06292' }}
    >
      <ShieldAlert className="w-5 h-5 text-[#F06292] shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#F06292]">
          Regulatory hard stop
        </p>
        <p className="text-sm text-[#1F2937] mt-1">{message}</p>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs text-[#6B7280] hover:text-[#1F2937] shrink-0"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  )
}
