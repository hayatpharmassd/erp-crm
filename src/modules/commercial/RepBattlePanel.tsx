import { useQuery } from '@tanstack/react-query'
import { Trophy, Target, TrendingUp, AlertCircle } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls, erpMetricLabelCls, erpMetricValueCls, ERP_POSITIVE, ERP_RECEIVABLES } from '@/lib/erpTheme'
import { cn, formatUSD } from '@/lib/utils'

type RepRow = {
  rep_profile_id: string
  full_name: string
  target_usd: number
  achieved_usd: number
  sales_volume_usd: number
  arrears_usd: number
}

interface Props {
  className?: string
  maxRows?: number
}

/** Admin “Rep Battle” — collection target vs achieved, sales volume, arrears. */
export default function RepBattlePanel({ className, maxRows = 6 }: Props) {
  const { data: rows = [], isLoading, isError } = useQuery({
    queryKey: ['rep_battle_leaderboard'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_rep_battle_leaderboard')
      if (error) throw error
      return (data ?? []) as RepRow[]
    },
    staleTime: 60_000,
  })

  const visible = rows.slice(0, maxRows)

  return (
    <section
      className={cn(
        erpCardCls,
        'p-5 shadow-sm border border-[#E0E3E6] bg-white',
        className,
      )}
    >
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-[#1F2937] flex items-center gap-2">
          <Trophy className="w-4 h-4 text-[#31C48D]" />
          Rep battle — today
        </h2>
        <p className="text-xs text-[#6B7280] mt-0.5">
          Collection target vs achieved, MTD sales, and overdue AR by rep.
        </p>
      </div>

      {isLoading ? (
        <div className="py-8 flex justify-center">
          <Spinner size="md" />
        </div>
      ) : isError ? (
        <p className="text-sm text-red-600">Could not load rep performance.</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-[#6B7280] text-center py-6 rounded-lg bg-[#F7F9FB] border border-[#E0E3E6]">
          No active sales reps on file.
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((rep, idx) => {
            const pct =
              rep.target_usd > 0
                ? Math.min(100, Math.round((rep.achieved_usd / rep.target_usd) * 100))
                : rep.achieved_usd > 0
                  ? 100
                  : 0
            return (
              <li
                key={rep.rep_profile_id}
                className="rounded-lg border border-[#E0E3E6] p-3 bg-[#F7F9FB]/50"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-[#1F2937]">
                    {idx === 0 ? '🥇 ' : idx === 1 ? '🥈 ' : idx === 2 ? '🥉 ' : ''}
                    {rep.full_name}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">
                    {pct}% of target
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[#E0E3E6] overflow-hidden mb-3">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: ERP_POSITIVE }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className={cn(erpMetricLabelCls, 'flex items-center justify-center gap-0.5')}>
                      <Target className="w-3 h-3" />
                      Collection
                    </p>
                    <p className={cn(erpMetricValueCls, 'text-sm mt-0.5')} style={{ color: ERP_POSITIVE }}>
                      {formatUSD(rep.achieved_usd)}
                    </p>
                    <p className="text-[10px] text-[#6B7280]">/ {formatUSD(rep.target_usd)}</p>
                  </div>
                  <div>
                    <p className={cn(erpMetricLabelCls, 'flex items-center justify-center gap-0.5')}>
                      <TrendingUp className="w-3 h-3" />
                      MTD sales
                    </p>
                    <p className={cn(erpMetricValueCls, 'text-sm mt-0.5')}>
                      {formatUSD(rep.sales_volume_usd)}
                    </p>
                  </div>
                  <div>
                    <p className={cn(erpMetricLabelCls, 'flex items-center justify-center gap-0.5')}>
                      <AlertCircle className="w-3 h-3" />
                      Arrears
                    </p>
                    <p
                      className={cn(erpMetricValueCls, 'text-sm mt-0.5')}
                      style={{ color: rep.arrears_usd > 0 ? ERP_RECEIVABLES : undefined }}
                    >
                      {formatUSD(rep.arrears_usd)}
                    </p>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
