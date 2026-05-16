import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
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
import { BarChart3, TrendingDown } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import ExportMenu from '@/components/export/ExportMenu'
import { wholesaleDb } from '@/lib/wholesaleDb'
import {
  ERP_CHART,
  ERP_CHROME,
  ERP_MAIN,
  ERP_POSITIVE,
  ERP_RECEIVABLES,
  erpCardCls,
  erpMetricLabelCls,
} from '@/lib/erpTheme'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

type MarginRow = {
  atc_group_code: string
  atc_group_label: string
  total_sales: number
  total_landed_cost: number
  gross_margin_pct: number
  line_count: number
}

type LeakageSku = {
  rank: number
  sku_id: string
  brand_name: string
  atc_code: string | null
  total_system_lsu: number
  total_counted_lsu: number
  net_variance_lsu: number
  abs_discrepancy_lsu: number
  stock_take_count: number
  last_posted_at: string | null
}

type LeakageTrend = {
  month_start: string
  total_abs_variance_lsu: number
  total_system_lsu: number
  total_counted_lsu: number
  skus_counted: number
}

function marginHeatColor(pct: number): string {
  if (pct >= 35) return '#31C48D'
  if (pct >= 25) return '#6EE7B7'
  if (pct >= 15) return '#FDE68A'
  if (pct >= 5) return '#FDBA74'
  return '#F06292'
}

export default function FinanceIntelligencePage() {
  const [months, setMonths] = useState(12)

  const marginQ = useQuery({
    queryKey: ['gross_margin_by_atc', months],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_gross_margin_by_atc', { p_months: months })
      if (error) throw error
      return (data ?? []) as MarginRow[]
    },
  })

  const leakageQ = useQuery({
    queryKey: ['stock_variance_leakage'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_stock_variance_leakage', { p_top_n: 5 })
      if (error) throw error
      const payload = (data ?? {}) as { top_skus?: LeakageSku[]; monthly_trend?: LeakageTrend[] }
      return {
        topSkus: payload.top_skus ?? [],
        trend: payload.monthly_trend ?? [],
      }
    },
  })

  const marginRows = marginQ.data ?? []
  const topSkus = leakageQ.data?.topSkus ?? []
  const trend = leakageQ.data?.trend ?? []

  const totalSales = useMemo(
    () => marginRows.reduce((s, r) => s + Number(r.total_sales), 0),
    [marginRows],
  )
  const blendedMargin = useMemo(() => {
    const sales = marginRows.reduce((s, r) => s + Number(r.total_sales), 0)
    const cost = marginRows.reduce((s, r) => s + Number(r.total_landed_cost), 0)
    return sales > 0 ? ((sales - cost) / sales) * 100 : 0
  }, [marginRows])

  const marginExport = () => ({
    title: 'Gross margin by ATC category',
    subtitle: `Rolling ${months} months · (Sales − Landed cost) / Sales`,
    filenameBase: `gross-margin-atc-${months}m`,
    headers: ['ATC', 'Category', 'Sales USD', 'Landed cost', 'Gross margin %', 'Lines'],
    rows: marginRows.map((r) => [
      r.atc_group_code,
      r.atc_group_label,
      r.total_sales,
      r.total_landed_cost,
      r.gross_margin_pct,
      r.line_count,
    ]),
    audit: {
      tableName: 'invoice_line_items',
      module: 'ERP' as const,
      resourceLabel: 'Gross margin ATC export',
    },
  })

  const leakageExport = () => ({
    title: 'Stock variance leakage — top SKUs',
    subtitle: 'Posted physical counts vs system stock',
    filenameBase: 'stock-variance-leakage',
    headers: [
      'Rank',
      'SKU',
      'ATC',
      'System LSU',
      'Counted LSU',
      'Net variance',
      'Abs discrepancy',
      'Takes',
      'Last posted',
    ],
    rows: topSkus.map((r) => [
      r.rank,
      r.brand_name,
      r.atc_code ?? '',
      r.total_system_lsu,
      r.total_counted_lsu,
      r.net_variance_lsu,
      r.abs_discrepancy_lsu,
      r.stock_take_count,
      r.last_posted_at ? formatDate(r.last_posted_at) : '',
    ]),
    audit: {
      tableName: 'physical_stock_take_lines',
      module: 'ERP' as const,
      resourceLabel: 'Variance leakage export',
    },
  })

  return (
    <div className="max-w-6xl mx-auto space-y-6" style={{ backgroundColor: ERP_CHROME }}>
      <header
        className={cn(erpCardCls, 'p-5 flex flex-wrap items-start justify-between gap-4')}
        style={{ backgroundColor: ERP_MAIN }}
      >
        <div>
          <h1 className="text-xl font-semibold text-[#1F2937] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#31C48D]" />
            Executive intelligence
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            Gross margin by therapeutic category and inventory leakage from physical stock-takes.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-[#6B7280]">
            Period
            <select
              className="ml-2 rounded-md border border-[#E0E3E6] bg-white px-2 py-1.5 text-sm"
              value={months}
              onChange={(e) => setMonths(Number(e.target.value))}
            >
              <option value={3}>3 months</option>
              <option value={6}>6 months</option>
              <option value={12}>12 months</option>
            </select>
          </label>
        </div>
      </header>

      <section className="grid sm:grid-cols-3 gap-3">
        <div className={cn(erpCardCls, 'p-4')} style={{ backgroundColor: ERP_MAIN }}>
          <p className={erpMetricLabelCls}>Blended gross margin</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums" style={{ color: ERP_POSITIVE }}>
            {blendedMargin.toFixed(1)}%
          </p>
        </div>
        <div className={cn(erpCardCls, 'p-4')} style={{ backgroundColor: ERP_MAIN }}>
          <p className={erpMetricLabelCls}>Total sales (period)</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#1F2937]">
            {formatCurrency(totalSales, 'USD')}
          </p>
        </div>
        <div className={cn(erpCardCls, 'p-4')} style={{ backgroundColor: ERP_MAIN }}>
          <p className={erpMetricLabelCls}>Top leakage SKU</p>
          <p className="mt-2 text-lg font-semibold text-[#1F2937] truncate">
            {topSkus[0]?.brand_name ?? '—'}
          </p>
          {topSkus[0] ? (
            <p className="text-xs text-[#F06292] mt-1 tabular-nums">
              {Number(topSkus[0].abs_discrepancy_lsu).toLocaleString()} LSU abs variance
            </p>
          ) : null}
        </div>
      </section>

      <section className={cn(erpCardCls, 'p-5')} style={{ backgroundColor: ERP_MAIN }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#1F2937]">Gross margin heatmap (ATC)</h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              (Total sales − landed cost) ÷ total sales by WHO ATC level-1 group.
            </p>
          </div>
          <ExportMenu disabled={!marginRows.length} getExportData={marginExport} />
        </div>

        {marginQ.isLoading ? (
          <div className="py-12 flex justify-center">
            <Spinner size="md" />
          </div>
        ) : marginRows.length === 0 ? (
          <p className="text-sm text-[#6B7280] py-8 text-center">No invoiced sales in this period.</p>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 mb-6">
              {marginRows.map((row) => (
                <div
                  key={row.atc_group_code}
                  className="rounded-lg border border-[#E0E3E6] p-3 transition-shadow hover:shadow-md"
                  style={{
                    backgroundColor: ERP_MAIN,
                    boxShadow: `inset 4px 0 0 ${marginHeatColor(Number(row.gross_margin_pct))}`,
                  }}
                >
                  <div className="flex justify-between gap-2">
                    <span className="text-xs font-semibold text-[#6B7280]">{row.atc_group_code}</span>
                    <span
                      className="text-sm font-bold tabular-nums"
                      style={{ color: marginHeatColor(Number(row.gross_margin_pct)) }}
                    >
                      {Number(row.gross_margin_pct).toFixed(1)}%
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[#1F2937] mt-1 leading-snug">
                    {row.atc_group_label}
                  </p>
                  <p className="text-xs text-[#6B7280] mt-2 tabular-nums">
                    {formatCurrency(Number(row.total_sales), 'USD')} sales ·{' '}
                    {formatCurrency(Number(row.total_landed_cost), 'USD')} cost
                  </p>
                </div>
              ))}
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={marginRows} margin={{ top: 8, right: 8, left: 0, bottom: 48 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ERP_CHART.grid} vertical={false} />
                  <XAxis
                    dataKey="atc_group_code"
                    tick={{ fill: ERP_CHART.text, fontSize: 11 }}
                    angle={-35}
                    textAnchor="end"
                    height={56}
                  />
                  <YAxis
                    tick={{ fill: ERP_CHART.text, fontSize: 11 }}
                    unit="%"
                    domain={[0, 'auto']}
                  />
                  <Tooltip
                    formatter={(v) => [`${Number(v ?? 0).toFixed(1)}%`, 'Gross margin']}
                    labelFormatter={(_, payload) =>
                      payload?.[0]?.payload?.atc_group_label ?? ''
                    }
                    contentStyle={{
                      borderRadius: 8,
                      border: `1px solid ${ERP_CHART.grid}`,
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="gross_margin_pct" radius={[4, 4, 0, 0]}>
                    {marginRows.map((entry) => (
                      <Cell
                        key={entry.atc_group_code}
                        fill={marginHeatColor(Number(entry.gross_margin_pct))}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>

      <section className={cn(erpCardCls, 'p-5')} style={{ backgroundColor: ERP_MAIN }}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#1F2937] flex items-center gap-2">
              <TrendingDown className="w-4 h-4 text-[#F06292]" />
              Leakage &amp; variance audit
            </h2>
            <p className="text-xs text-[#6B7280] mt-0.5">
              System stock vs physical count — top SKUs by cumulative absolute discrepancy.
            </p>
          </div>
          <ExportMenu disabled={!topSkus.length} getExportData={leakageExport} />
        </div>

        {leakageQ.isLoading ? (
          <div className="py-12 flex justify-center">
            <Spinner size="md" />
          </div>
        ) : (
          <div className="grid lg:grid-cols-2 gap-6">
            <div>
              <p className={erpMetricLabelCls} style={{ marginBottom: 8 }}>
                Top 5 discrepancy SKUs
              </p>
              {topSkus.length === 0 ? (
                <p className="text-sm text-[#6B7280]">No posted stock-takes yet.</p>
              ) : (
                <ul className="divide-y divide-[#E0E3E6]">
                  {topSkus.map((row) => (
                    <li key={row.sku_id} className="py-3 flex gap-3">
                      <span className="w-6 h-6 rounded-full bg-[#F7F9FB] border border-[#E0E3E6] text-xs font-bold flex items-center justify-center text-[#6B7280]">
                        {row.rank}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm text-[#1F2937] truncate">{row.brand_name}</p>
                        <p className="text-xs text-[#6B7280]">
                          {row.atc_code ?? 'No ATC'} · {row.stock_take_count} take(s)
                        </p>
                        <div className="flex gap-4 mt-1 text-xs tabular-nums">
                          <span>
                            System{' '}
                            <strong>{Number(row.total_system_lsu).toLocaleString()}</strong>
                          </span>
                          <span>
                            Physical{' '}
                            <strong>{Number(row.total_counted_lsu).toLocaleString()}</strong>
                          </span>
                          <span style={{ color: ERP_RECEIVABLES }}>
                            Δ {Number(row.net_variance_lsu).toLocaleString()}
                          </span>
                        </div>
                      </div>
                      <span
                        className="text-sm font-semibold tabular-nums shrink-0"
                        style={{ color: ERP_RECEIVABLES }}
                      >
                        {Number(row.abs_discrepancy_lsu).toLocaleString()} LSU
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <p className={erpMetricLabelCls} style={{ marginBottom: 8 }}>
                Variance over time (monthly)
              </p>
              {trend.length === 0 ? (
                <p className="text-sm text-[#6B7280]">Trend builds as stock-takes are posted.</p>
              ) : (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trend}>
                      <CartesianGrid strokeDasharray="3 3" stroke={ERP_CHART.grid} vertical={false} />
                      <XAxis
                        dataKey="month_start"
                        tickFormatter={(v) => String(v).slice(0, 7)}
                        tick={{ fill: ERP_CHART.text, fontSize: 10 }}
                      />
                      <YAxis tick={{ fill: ERP_CHART.text, fontSize: 10 }} />
                      <Tooltip
                        labelFormatter={(v) => formatDate(String(v))}
                        formatter={(v) => [Number(v ?? 0).toLocaleString(), 'Abs variance LSU']}
                      />
                      <Bar
                        dataKey="total_abs_variance_lsu"
                        fill={ERP_RECEIVABLES}
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
