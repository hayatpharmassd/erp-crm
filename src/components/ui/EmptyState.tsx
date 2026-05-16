import type { ReactNode } from 'react'
import { Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Props {
  /** Short description (shown as secondary line). */
  message?: string
  /** Optional bold line above `message`. */
  title?: string
  /** Primary action (e.g. Button). */
  action?: ReactNode
  className?: string
}

export default function EmptyState({
  message = 'No data yet.',
  title,
  action,
  className,
}: Props) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-14 text-center',
        className,
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-muted">
        <Inbox className="h-5 w-5 text-muted-foreground" strokeWidth={1.5} aria-hidden />
      </div>
      {title ? (
        <p className="text-sm font-semibold text-foreground">{title}</p>
      ) : null}
      <p className={cn('max-w-sm text-sm text-muted-foreground', title ? 'mt-1' : '')}>{message}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  )
}
