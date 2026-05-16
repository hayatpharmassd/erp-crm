import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { WeeklyCompiledSnapshot } from './compileWeeklyMetrics'

const HEAT = {
  A: '#34d399',
  B: '#fbbf24',
  C: '#94a3b8',
} as const

export function TerritoryCoverageHeatExecutive({
  territory_band,
}: {
  territory_band: WeeklyCompiledSnapshot['territory_band']
}) {
  const chartData = territory_band.map((b) => ({
    segment: `Tier ${b.segment}`,
    intensity: b.assigned === 0 ? 0 : Math.round((b.visited / b.assigned) * 100),
    visited: b.visited,
    assigned: b.assigned,
  }))

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px] items-center">
      <div className="h-52 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
            <XAxis dataKey="segment" stroke="hsl(var(--muted-foreground))" tick={{ fill: 'hsl(var(--foreground))', fontSize: 11 }} axisLine={false} />
            <YAxis
              stroke="hsl(var(--muted-foreground))"
              tick={{ fill: 'hsl(var(--foreground))', fontSize: 11 }}
              axisLine={false}
              domain={[0, 100]}
              tickFormatter={(v) => `${v}%`}
            />
            <Tooltip
              cursor={{ fill: 'rgba(255,255,255,0.04)' }}
              contentStyle={{
                background: 'hsl(var(--popover))',
                border: '1px solid hsl(var(--border))',
                borderRadius: 10,
                fontSize: 12,
              }}
              labelStyle={{ color: 'hsl(var(--popover-foreground))' }}
              formatter={(value: unknown, _name: unknown, item: { payload?: unknown }) => {
                const num = Number(value ?? 0)
                const payload = item?.payload as { visited?: number; assigned?: number } | undefined
                return [`${num}% (${payload?.visited ?? 0}/${payload?.assigned ?? 0} sites)`, 'Coverage']
              }}
            />
            <Bar dataKey="intensity" radius={[8, 8, 4, 4]}>
              {chartData.map((_, i) => (
                <Cell
                  key={i}
                  fill={
                    territory_band[i]?.segment === 'A'
                      ? HEAT.A
                      : territory_band[i]?.segment === 'B'
                        ? HEAT.B
                        : HEAT.C
                  }
                  opacity={0.92}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm dark:border-white/[0.08] dark:bg-black/35">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Territory heatmap</p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Coverage intensity by facility tier among sites assigned to you in the analytics window.
        </p>
        <div className="flex flex-wrap gap-3 text-[11px] text-foreground/80 dark:text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" /> Tier A
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Tier B
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-400" /> Tier C
          </span>
        </div>
      </div>
    </div>
  )
}

export function CoverageExecutiveStrip({
  coverage_pct,
  pharmacy_visits,
  doctor_visits,
  stock_issue_count,
  expiry_alert_count,
}: {
  coverage_pct: number | null
  pharmacy_visits: number
  doctor_visits: number
  stock_issue_count: number
  expiry_alert_count: number
}) {
  const tiles = [
    { label: 'Coverage', value: coverage_pct == null ? '—' : `${coverage_pct}%`, hint: 'Assigned facilities touched (7d window)' },
    { label: 'Pharmacy touches', value: String(pharmacy_visits), hint: 'Smart visits in rolling window' },
    { label: 'Doctor touches', value: String(doctor_visits), hint: 'Detailing completions (7d)' },
    { label: 'OOS alerts', value: String(stock_issue_count), hint: 'Distinct stock-out flags from audits' },
    { label: 'Expiry risks', value: String(expiry_alert_count), hint: 'Expiry pressure lines surfaced' },
  ]
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
      {tiles.map((t) => (
        <div
          key={t.label}
          className="rounded-xl border border-border bg-card px-3 py-3 shadow-sm dark:border-white/[0.07] dark:bg-white/[0.03] dark:shadow-inner dark:shadow-black/40"
        >
          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t.label}</p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-foreground dark:text-white">{t.value}</p>
          <p className="mt-1 text-[10px] text-muted-foreground leading-snug">{t.hint}</p>
        </div>
      ))}
    </div>
  )
}
