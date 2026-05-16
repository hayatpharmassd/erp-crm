import { Shield } from 'lucide-react'
import { cn } from '@/lib/utils'

interface Props {
  strategy: string
  className?: string
  /** Shown below strategy (e.g. LTR brand carousel). */
  children?: React.ReactNode
}

/** Visible to field users — strategy text only (Black Box). */
export default function HifeBattlecardPanel({ strategy, className, children }: Props) {
  return (
    <section
      className={cn(
        'rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-4',
        className,
      )}
    >
      <div>
        <div className="flex items-start gap-2 mb-2">
          <Shield className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <h2 className="text-sm font-semibold text-foreground">Detailing strategy</h2>
        </div>
        <p className="text-sm text-foreground leading-relaxed">{strategy}</p>
        <p className="text-[10px] text-muted-foreground mt-2">
          Generated from HIFE logic engine. Psychographic scores are not shown in the field view.
        </p>
      </div>
      {children}
    </section>
  )
}
