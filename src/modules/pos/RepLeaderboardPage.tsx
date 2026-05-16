import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Crown, Medal, Trophy, Zap } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'

type Leader = {
  profile_id: string
  full_name: string
  app_role: string
  total_xp: number
  rank_name: string
  leaderboard_rank: number
}

type XpProfile = {
  profile_id: string
  total_xp: number
  week_xp: number
  rank_name: string
  rank_level: number
  xp_to_next: number
  progress_pct: number
  xp_breakdown: { sales_xp: number; aged_invoice_xp: number; cold_chain_xp: number }
}

const RANK_COLORS: Record<string, string> = {
  'Bronze Distributor': 'from-amber-700/20 to-amber-900/10 border-amber-600/40',
  'Silver Distributor': 'from-slate-300/30 to-slate-400/10 border-slate-400/50',
  'Gold Distributor': 'from-yellow-400/25 to-amber-500/10 border-yellow-500/50',
  'Platinum Distributor': 'from-violet-400/20 to-fuchsia-500/10 border-violet-400/50',
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1) return <Crown className="w-5 h-5 text-yellow-500" />
  if (rank === 2) return <Medal className="w-5 h-5 text-slate-400" />
  if (rank === 3) return <Medal className="w-5 h-5 text-amber-700" />
  return <span className="text-xs font-mono text-[#6B7280] w-5 text-center">#{rank}</span>
}

export default function RepLeaderboardPage() {
  const { user } = useAuth()
  const [period, setPeriod] = useState<'week' | 'month'>('week')

  const { data: me, isLoading: meLoading } = useQuery({
    queryKey: queryKeys.gamification.myXp(user?.id ?? ''),
    queryFn: async (): Promise<XpProfile> => {
      const { data, error } = await wholesaleDb.rpc('get_rep_xp_profile', {
        p_profile_id: user?.id ?? null,
      })
      if (error) throw error
      return data as XpProfile
    },
    enabled: !!user?.id,
  })

  const { data: board, isLoading: boardLoading } = useQuery({
    queryKey: queryKeys.gamification.leaderboard(period),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_rep_leaderboard', { p_period: period })
      if (error) throw error
      return data as { leaders: Leader[]; from_date: string; to_date: string }
    },
    refetchInterval: 30_000,
  })

  const leaders = board?.leaders ?? []
  const loading = meLoading || boardLoading

  return (
    <div className="min-h-full space-y-6" style={{ background: 'linear-gradient(180deg, #0f172a 0%, #1e293b 40%, #F7F9FB 40%)' }}>
      <div className="pt-2 text-white">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/60">Commercial · Gamification</p>
        <h1 className="text-2xl font-bold flex items-center gap-2 mt-1">
          <Trophy className="w-7 h-7 text-yellow-400" />
          Rep leaderboard
        </h1>
        <p className="text-sm text-white/70 mt-1">
          $100 sold = 1 XP · 50 XP aged invoice clear · 100 XP cold-chain manifest
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner size="md" />
        </div>
      ) : (
        <>
          {me ? (
            <div
              className={cn(
                'rounded-2xl border p-5 bg-gradient-to-br shadow-lg',
                RANK_COLORS[me.rank_name] ?? RANK_COLORS['Bronze Distributor'],
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Your rank</p>
                  <p className="text-2xl font-bold text-[#1F2937] mt-0.5">{me.rank_name}</p>
                  <p className="text-sm text-[#6B7280] flex items-center gap-1 mt-1">
                    <Zap className="w-4 h-4 text-yellow-500" />
                    {me.total_xp.toLocaleString()} XP (90d) · {me.week_xp} this week
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-[#6B7280]">Next level</p>
                  <p className="font-mono font-semibold text-[#31C48D]">
                    {me.xp_to_next > 0 ? `${me.xp_to_next} XP to go` : 'Max rank'}
                  </p>
                </div>
              </div>
              <div className="mt-4 h-3 rounded-full bg-white/80 overflow-hidden border border-[#E0E3E6]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#31C48D] to-emerald-400 transition-all duration-700"
                  style={{ width: `${Math.min(100, me.progress_pct)}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 text-center text-xs">
                <div className="rounded-lg bg-white/70 p-2">
                  <p className="text-[#6B7280]">Sales</p>
                  <p className="font-bold">{me.xp_breakdown?.sales_xp ?? 0}</p>
                </div>
                <div className="rounded-lg bg-white/70 p-2">
                  <p className="text-[#6B7280]">Aged AR</p>
                  <p className="font-bold">{me.xp_breakdown?.aged_invoice_xp ?? 0}</p>
                </div>
                <div className="rounded-lg bg-white/70 p-2">
                  <p className="text-[#6B7280]">Cold chain</p>
                  <p className="font-bold">{me.xp_breakdown?.cold_chain_xp ?? 0}</p>
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex gap-2">
            {(['week', 'month'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={cn(
                  'rounded-full px-4 py-1.5 text-sm font-medium',
                  period === p ? 'bg-[#31C48D] text-white' : 'bg-white border border-[#E0E3E6]',
                )}
              >
                This {p}
              </button>
            ))}
          </div>

          <div className={erpCardCls + ' overflow-hidden p-0'}>
            {leaders.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#6B7280]">No XP scored this period yet — close a sale to enter.</p>
            ) : (
              <ul className="divide-y divide-[#E0E3E6]">
                {leaders.map((l) => (
                  <li
                    key={l.profile_id}
                    className={cn(
                      'flex items-center gap-4 px-4 py-4',
                      l.profile_id === user?.id && 'bg-[#31C48D]/5',
                    )}
                  >
                    <RankBadge rank={l.leaderboard_rank} />
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#31C48D] to-emerald-600 flex items-center justify-center text-white font-bold text-sm shrink-0">
                      {(l.full_name || '?').charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{l.full_name}</p>
                      <p className="text-xs text-[#6B7280]">{l.rank_name}</p>
                    </div>
                    <p className="text-lg font-bold tabular-nums text-[#31C48D]">{l.total_xp} XP</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="text-center text-sm">
            <Link to="/sales/quick-invoice" className="text-[#31C48D] font-medium hover:underline">
              Fast-sale POS →
            </Link>
          </p>
        </>
      )}
    </div>
  )
}
