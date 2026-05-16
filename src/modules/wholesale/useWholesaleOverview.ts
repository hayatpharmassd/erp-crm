import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { useForexStore } from '@/store/useForexStore'
import type { WholesaleDashboardOverview } from '@/types/wholesaleSchema'

async function fetchOverviewFallback(
  repProfileId: string | null,
): Promise<WholesaleDashboardOverview> {
  const today = new Date().toISOString().slice(0, 10)

  let targetUsd = 0
  let targetSsp = 0
  try {
    let tq = wholesaleDb
      .from('rep_daily_collection_targets')
      .select('target_usd, target_ssp')
      .eq('target_date', today)
    if (repProfileId) tq = tq.eq('rep_profile_id', repProfileId)
    const { data: targets } = await tq
    for (const row of (targets ?? []) as Array<{ target_usd?: number; target_ssp?: number }>) {
      targetUsd += Number(row.target_usd ?? 0)
      targetSsp += Number(row.target_ssp ?? 0)
    }
  } catch {
    /* table may not exist yet */
  }

  let collectedTodayUsd = 0
  let dcq = supabase
    .from('daily_collections')
    .select('submitted_usd, net_sales_usd')
    .eq('date', today)
    .eq('status', 'confirmed')
    .is('deleted_at', null)
  if (repProfileId) dcq = dcq.eq('submitted_by', repProfileId)
  const { data: collections } = await dcq
  collectedTodayUsd = (collections ?? []).reduce(
    (s, r) => s + Number(r.submitted_usd ?? r.net_sales_usd ?? 0),
    0,
  )

  const unreconciled: WholesaleDashboardOverview['unreconciled_cash'] = []
  try {
    const { data: custodyRows } = await wholesaleDb.from('v_cash_in_custody').select('*')
    for (const row of (custodyRows ?? []) as Array<Record<string, unknown>>) {
      const equiv = Number(row.custody_usd_equiv ?? 0)
      if (equiv <= 1000) continue
      if (repProfileId && row.rep_profile_id !== repProfileId) continue
      unreconciled.push({
        rep_profile_id: String(row.rep_profile_id),
        full_name: (row.full_name as string | null) ?? null,
        app_role: String(row.app_role ?? ''),
        custody_usd: Number(row.custody_usd ?? 0),
        custody_ssp: Number(row.custody_ssp ?? 0),
        custody_usd_equiv: equiv,
      })
    }
  } catch {
    const { data: smart } = await supabase.rpc('get_admin_smart_alerts', {
      p_rate_ssp_per_usd: null,
      p_refresh_velocity: false,
    })
    const payload = smart as {
      unreconciled_cash_above_threshold_usd_equiv?: Array<{
        user_id: string
        full_name: string | null
        app_role: string
        unreconciled_usd: number
        unreconciled_ssp: number
        unreconciled_cash_holdings: number
      }>
    } | null
    for (const c of payload?.unreconciled_cash_above_threshold_usd_equiv ?? []) {
      if (repProfileId && c.user_id !== repProfileId) continue
      unreconciled.push({
        rep_profile_id: c.user_id,
        full_name: c.full_name,
        app_role: c.app_role,
        custody_usd: c.unreconciled_usd,
        custody_ssp: c.unreconciled_ssp,
        custody_usd_equiv: c.unreconciled_cash_holdings,
      })
    }
  }

  return {
    cash_to_collect: {
      target_usd: targetUsd,
      target_ssp: targetSsp,
      collected_today_usd: collectedTodayUsd,
      remaining_usd: Math.max(targetUsd - collectedTodayUsd, 0),
    },
    stock_out_risks: [],
    unreconciled_cash: unreconciled.slice(0, 15),
  }
}

export function useWholesaleOverview(repProfileId: string | null | undefined, enabled = true) {
  const forexRate = useForexStore((s) => s.forexRate)

  return useQuery({
    queryKey: ['wholesale_dashboard_overview', repProfileId ?? 'org', forexRate],
    enabled,
    queryFn: async (): Promise<WholesaleDashboardOverview> => {
      const { data, error } = await supabase.rpc('get_wholesale_dashboard_overview', {
        p_rep_profile_id: repProfileId ?? null,
        p_rate_ssp_per_usd: forexRate ?? null,
      })
      if (!error && data) return data as unknown as WholesaleDashboardOverview

      return fetchOverviewFallback(repProfileId ?? null)
    },
  })
}
