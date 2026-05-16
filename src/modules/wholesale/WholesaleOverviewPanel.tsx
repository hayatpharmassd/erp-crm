import { Link } from 'react-router-dom'
import { Wallet, PackageMinus, Users } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { formatUSD, formatSSP } from '@/lib/utils'
import {
  erpCardCls,
  erpMetricCardCls,
  erpMetricLabelCls,
  erpMetricValueCls,
  ERP_POSITIVE,
  ERP_RECEIVABLES,
} from '@/lib/erpTheme'
import { useWholesaleOverview } from './useWholesaleOverview'
import { cn } from '@/lib/utils'

interface Props {
  repProfileId?: string | null
  title?: string
  className?: string
}

export default function WholesaleOverviewPanel({
  repProfileId = null,
  title = 'Wholesale overview',
  className,
}: Props) {
  const { data, isLoading, isError } = useWholesaleOverview(repProfileId)

  if (isLoading) {
    return (
      <div className={cn(erpCardCls, 'p-8 flex justify-center', className)}>
        <Spinner size="md" />
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className={cn(erpCardCls, 'p-4 text-sm text-[#6B7280]', className)}>
        Overview metrics unavailable — apply the wholesale migration or check connectivity.
      </div>
    )
  }

  const cash = data.cash_to_collect

  return (
    <section className={cn('space-y-4', className)}>
      <h2 className="text-[10px] font-semibold text-[#6B7280] uppercase tracking-widest">{title}</h2>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={erpMetricCardCls}>
          <Wallet className="w-4 h-4 mx-auto mb-1 text-[#31C48D]" aria-hidden />
          <p className={erpMetricLabelCls}>Cash to be collected</p>
          <p className={erpMetricValueCls} style={{ color: ERP_POSITIVE }}>
            {formatUSD(cash.remaining_usd)}
          </p>
          <p className="text-[11px] text-[#6B7280] mt-1 tabular-nums">
            Target {formatUSD(cash.target_usd)} · Today {formatUSD(cash.collected_today_usd)}
          </p>
          {cash.target_ssp > 0 ? (
            <p className="text-[10px] text-[#6B7280] tabular-nums">SSP target {formatSSP(cash.target_ssp)}</p>
          ) : null}
          <Link to="/collections" className="text-[11px] text-[#1F2937] underline mt-2 inline-block">
            Collections →
          </Link>
        </div>

        <div className={erpMetricCardCls}>
          <PackageMinus className="w-4 h-4 mx-auto mb-1 text-[#F06292]" aria-hidden />
          <p className={erpMetricLabelCls}>Stock-out risks</p>
          <p className={erpMetricValueCls} style={{ color: ERP_RECEIVABLES }}>
            {data.stock_out_risks.length}
          </p>
          <p className="text-[11px] text-[#6B7280] mt-1">SKUs below reorder level</p>
          {data.stock_out_risks.length > 0 ? (
            <ul className="mt-2 text-left text-[11px] text-[#1F2937] space-y-1 max-h-24 overflow-y-auto w-full">
              {data.stock_out_risks.slice(0, 5).map((s) => (
                <li key={s.sku_id} className="flex justify-between gap-2 border-b border-[#E0E3E6]/60 pb-0.5">
                  <span className="truncate">{s.brand_name ?? s.sku_id.slice(0, 8)}</span>
                  <span className="tabular-nums shrink-0 text-[#F06292]">
                    {Number(s.on_hand_lsu).toFixed(0)} / {Number(s.min_qty_lsu).toFixed(0)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-[#6B7280] mt-2">No items below reorder threshold.</p>
          )}
        </div>

        <div className={erpMetricCardCls}>
          <Users className="w-4 h-4 mx-auto mb-1 text-amber-600" aria-hidden />
          <p className={erpMetricLabelCls}>Unreconciled cash</p>
          <p className={erpMetricValueCls}>{data.unreconciled_cash.length}</p>
          <p className="text-[11px] text-[#6B7280] mt-1">Reps holding &gt; $1k USD equiv.</p>
          {data.unreconciled_cash.length > 0 ? (
            <ul className="mt-2 text-left text-[11px] text-[#1F2937] space-y-1 max-h-24 overflow-y-auto w-full">
              {data.unreconciled_cash.slice(0, 4).map((u) => (
                <li key={u.rep_profile_id} className="flex justify-between gap-2">
                  <span className="truncate">{u.full_name ?? '—'}</span>
                  <span className="tabular-nums shrink-0">{formatUSD(u.custody_usd_equiv)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <Link to="/custody" className="text-[11px] text-[#1F2937] underline mt-2 inline-block">
            Custody →
          </Link>
        </div>
      </div>
    </section>
  )
}
