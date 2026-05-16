import { benefitToImpactStatement } from '@/lib/benefitImpactStatement'
import { cn } from '@/lib/utils'

interface Props {
  benefit: string
  className?: string
}

/** Presents PM benefit copy as a professional impact line for doctor detailing. */
export default function BenefitImpactStatement({ benefit, className }: Props) {
  const impact = benefitToImpactStatement(benefit)
  if (!impact) return null

  return (
    <p className={cn('text-sm text-foreground/90 leading-relaxed pl-3 border-l-2 border-emerald-500/40', className)}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 block mb-1">
        Impact statement
      </span>
      {impact}
    </p>
  )
}
