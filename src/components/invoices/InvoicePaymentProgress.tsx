import { cn, formatCurrency } from '@/lib/utils'

type Props = {
  total: number
  paid: number
  currency: string
  className?: string
}

export default function InvoicePaymentProgress({ total, paid, currency, className }: Props) {
  const safeTotal = Math.max(total, 0)
  const safePaid = Math.min(Math.max(paid, 0), safeTotal || paid)
  const pct = safeTotal > 0 ? Math.round((safePaid / safeTotal) * 100) : safePaid > 0 ? 100 : 0
  const balance = Math.max(safeTotal - safePaid, 0)

  return (
    <div className={cn('min-w-[120px]', className)}>
      <div className="h-1.5 rounded-full bg-[#E0E3E6] overflow-hidden">
        <div
          className={cn(
            'h-full rounded-full transition-all',
            pct >= 100 ? 'bg-[#31C48D]' : pct > 0 ? 'bg-[#60A5FA]' : 'bg-transparent',
          )}
          style={{ width: `${Math.min(pct, 100)}%` }}
        />
      </div>
      <p className="text-[10px] text-[#6B7280] mt-1 tabular-nums">
        {formatCurrency(safePaid, currency)} / {formatCurrency(safeTotal, currency)}
        {balance > 0.01 ? (
          <span className="text-[#F06292]"> · {formatCurrency(balance, currency)} due</span>
        ) : null}
      </p>
    </div>
  )
}
