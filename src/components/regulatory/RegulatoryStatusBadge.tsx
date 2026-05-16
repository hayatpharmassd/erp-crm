import { cn } from '@/lib/utils'
import {
  REGULATORY_STATUS_LABELS,
  type RegulatoryProductStatus,
} from '@/lib/regulatoryTypes'

const STYLES: Record<RegulatoryProductStatus, string> = {
  notification_pending: 'bg-amber-100 text-amber-900 border-amber-200',
  authorized_for_import: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  seized_recalled: 'bg-red-100 text-red-900 border-red-200',
}

interface Props {
  status: string | null | undefined
  className?: string
}

export default function RegulatoryStatusBadge({ status, className }: Props) {
  const key = (status ?? 'notification_pending') as RegulatoryProductStatus
  const label = REGULATORY_STATUS_LABELS[key] ?? status ?? 'Unknown'

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        STYLES[key] ?? 'bg-gray-100 text-gray-700 border-gray-200',
        className,
      )}
    >
      {label}
    </span>
  )
}
