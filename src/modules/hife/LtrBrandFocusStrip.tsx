import { Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Product } from '../../types'
import { formatLtrReferenceUsd } from './ltrDisplay'

interface Props {
  products: Product[]
  isLoading?: boolean
  className?: string
  /** Panel title — defaults to LTR-focused copy */
  title?: string
}

/**
 * Brand-forward strip for detailing / seeding — brand name primary, generic/chemical secondary.
 */
export default function LtrBrandFocusStrip({
  products,
  isLoading,
  className,
  title = 'Exclusive LTR brands (reference list)',
}: Props) {
  if (isLoading) {
    return (
      <div className={cn('rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-sm text-muted-foreground', className)}>
        Loading promoted products…
      </div>
    )
  }

  if (products.length === 0) {
    return (
      <div className={cn('rounded-xl border border-amber-500/25 bg-amber-50/50 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-900 dark:text-amber-200', className)}>
        No LTR-exclusive products in the registry yet. Ask an admin to add rows under <strong>CRM → Product registry</strong>{' '}
        with <strong>Exclusive LTR</strong> enabled.
      </div>
    )
  }

  return (
    <section className={cn('rounded-xl border border-primary/20 bg-gradient-to-br from-primary/5 to-card overflow-hidden', className)}>
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border/60 bg-muted/30">
        <Sparkles className="w-4 h-4 text-primary shrink-0" aria-hidden />
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">{title}</h3>
      </div>
      <div className="flex gap-3 overflow-x-auto px-3 py-3 scrollbar-thin">
        {products.map((p) => (
          <div
            key={p.id}
            className="min-w-[200px] max-w-[260px] shrink-0 rounded-lg border border-border bg-card px-3 py-2.5 shadow-sm"
          >
            <p className="text-sm font-semibold text-foreground leading-tight">{p.brand_name}</p>
            {p.generic_name ? (
              <p className="text-[11px] text-muted-foreground mt-1 leading-snug line-clamp-2">{p.generic_name}</p>
            ) : (
              <p className="text-[10px] text-muted-foreground/70 mt-1 italic">No INN on file</p>
            )}
            <dl className="mt-2 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px]">
              <dt className="text-muted-foreground">Target retail</dt>
              <dd className="font-mono tabular-nums text-right">{formatLtrReferenceUsd(p.target_retail_price)}</dd>
              <dt className="text-muted-foreground">Min wholesale</dt>
              <dd className="font-mono tabular-nums text-right">{formatLtrReferenceUsd(p.min_wholesale_price)}</dd>
            </dl>
          </div>
        ))}
      </div>
      <p className="px-4 pb-2 text-[10px] text-muted-foreground">
        Reference prices only — not synced to live wholesale or batch stock.
      </p>
    </section>
  )
}
