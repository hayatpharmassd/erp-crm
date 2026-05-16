import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Crown, Flame, Trophy } from 'lucide-react'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { cn } from '@/lib/utils'
import '@/modules/gamification/repBattle.css'

type TopRep = {
  profile_id: string
  full_name: string
  total_xp: number
  rank_name: string
}

const PODIUM = [
  'ring-yellow-400/80 shadow-yellow-400/20',
  'ring-slate-300/80 shadow-slate-300/20',
  'ring-amber-600/80 shadow-amber-600/20',
]

type Props = {
  expanded?: boolean
}

export default function RepBattleWidget({ expanded = true }: Props) {
  const { data: top = [], isLoading } = useQuery({
    queryKey: queryKeys.gamification.weeklyTop3(),
    queryFn: async (): Promise<TopRep[]> => {
      const { data, error } = await wholesaleDb.rpc('get_rep_weekly_top3')
      if (error) throw error
      return (data ?? []) as TopRep[]
    },
    refetchInterval: 45_000,
  })

  if (!expanded) return null

  return (
    <div className="mx-2 mb-2 rounded-xl border border-[#31C48D]/25 bg-gradient-to-br from-[#0f172a] via-[#1e293b] to-[#0f172a] p-3 text-white shadow-md rep-battle-pulse">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-[10px] font-bold uppercase tracking-widest text-[#31C48D] flex items-center gap-1">
          <Flame className="w-3 h-3 text-orange-400 animate-pulse" />
          Rep battle
        </p>
        <Link
          to="/pos/leaderboard"
          className="text-[10px] text-white/70 hover:text-[#31C48D] flex items-center gap-0.5"
        >
          <Trophy className="w-3 h-3" />
          All
        </Link>
      </div>

      {isLoading ? (
        <p className="text-[10px] text-white/50 py-2 text-center">Loading…</p>
      ) : top.length === 0 ? (
        <p className="text-[10px] text-white/50 py-2 text-center">No XP this week yet</p>
      ) : (
        <ul className="space-y-2">
          {top.map((rep, i) => (
            <li key={rep.profile_id} className="flex items-center gap-2">
              <div
                className={cn(
                  'w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ring-2 shadow',
                  PODIUM[i] ?? 'ring-white/20',
                  'bg-gradient-to-br from-[#31C48D] to-emerald-700',
                )}
              >
                {(rep.full_name || '?').charAt(0)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold truncate flex items-center gap-1">
                  {i === 0 ? <Crown className="w-3 h-3 text-yellow-400 shrink-0" /> : null}
                  {rep.full_name}
                </p>
                <p className="text-[10px] text-white/55 truncate">{rep.rank_name}</p>
              </div>
              <span className="text-xs font-bold text-[#31C48D] tabular-nums">{rep.total_xp}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
