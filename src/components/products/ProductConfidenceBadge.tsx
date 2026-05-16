import { ShieldCheck } from 'lucide-react'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import { cn } from '@/lib/utils'

interface Props {
  status: string | null | undefined
  className?: string
}

/** Regulatory status surfaced as a detailing "confidence" anchor for Med Reps. */
export default function ProductConfidenceBadge({ status, className }: Props) {
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/80 dark:bg-emerald-950/30 dark:border-emerald-800/50 px-4 py-3',
        className,
      )}
    >
      <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden />
      <div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-800 dark:text-emerald-300 mb-1.5">
          Confidence badge
        </p>
        <p className="text-xs text-muted-foreground mb-2">
          Regulatory status from compliance module — use when opening the call.
        </p>
        <RegulatoryStatusBadge status={status} className="text-[11px] px-2.5 py-1" />
      </div>
    </div>
  )
}
