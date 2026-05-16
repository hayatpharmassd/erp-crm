import { cn } from '@/lib/utils'
import { erpMetricCardCls, erpMetricLabelCls, erpMetricValueCls } from '@/lib/erpTheme'

interface Props {
  label: string
  value: string
  sub?: string
  trend?: 'up' | 'down' | 'neutral'
  className?: string
  valueClassName?: string
}

export default function StatCard({ label, value, sub, className, valueClassName }: Props) {
  return (
    <div className={cn(erpMetricCardCls, className)}>
      <p className={erpMetricLabelCls}>{label}</p>
      <p className={cn(erpMetricValueCls, valueClassName)}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-[#6B7280]">{sub}</p> : null}
    </div>
  )
}
