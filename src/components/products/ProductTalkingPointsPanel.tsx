import { MessageSquare } from 'lucide-react'
import BenefitImpactStatement from '@/components/products/BenefitImpactStatement'
import ProductConfidenceBadge from '@/components/products/ProductConfidenceBadge'
import type { ProductTalkingPoint } from '@/lib/productTalkingPoints'
import { cn } from '@/lib/utils'

interface Props {
  points: ProductTalkingPoint[]
  regulatoryStatus: string | null | undefined
  className?: string
}

export default function ProductTalkingPointsPanel({ points, regulatoryStatus, className }: Props) {
  return (
    <section className={cn('space-y-4', className)}>
      <ProductConfidenceBadge status={regulatoryStatus} />

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-primary" aria-hidden />
          <h2 className="text-sm font-semibold">Talking points</h2>
        </div>

        {points.length === 0 ? (
          <p className="text-sm text-muted-foreground p-4">
            No feature/benefit pairs configured yet. Ask marketing to complete the detailing template on this SKU.
          </p>
        ) : (
          <ol className="divide-y divide-border">
            {points.map((point) => (
              <li key={point.index} className="p-4 space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Point {point.index}
                  </span>
                </div>
                {point.feature ? (
                  <p className="text-sm font-semibold text-foreground">{point.feature}</p>
                ) : null}
                {point.benefit ? <BenefitImpactStatement benefit={point.benefit} /> : null}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}
