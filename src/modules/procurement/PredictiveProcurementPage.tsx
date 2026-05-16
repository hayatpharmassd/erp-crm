import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, FileText, TrendingUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'

type RestockLine = {
  sku_id: string
  brand_name: string
  daily_velocity: number
  current_stock_lsu: number
  lead_time_days: number
  demand_during_lead_time: number
  landed_cost: number
  priority: string
  days_until_stockout: number
  suggested_lsu_60d: number
  ai_signal: string | null
}

export default function PredictiveProcurementPage() {
  const qc = useQueryClient()
  const [supplier, setSupplier] = useState('')

  const { data, isLoading, refetch } = useQuery({
    queryKey: queryKeys.procurement.predictivePlan(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_predictive_restock_plan')
      if (error) throw error
      return row as { forex_context: number; lines: RestockLine[] }
    },
  })

  const createPo = useMutation({
    mutationFn: async () => {
      const criticalIds = (data?.lines ?? [])
        .filter((l) => l.priority === 'critical_restock' && l.suggested_lsu_60d > 0)
        .map((l) => l.sku_id)
      const { data: res, error } = await wholesaleDb.rpc('create_draft_purchase_order_from_restock', {
        p_sku_ids: criticalIds.length ? criticalIds : null,
        p_cover_days: 60,
        p_supplier_name: supplier.trim() || null,
      })
      if (error) throw error
      return res as { po_number: string; line_count: number; total_estimated_usd: number }
    },
    onSuccess: (res) => {
      toast.success(`Draft PO ${res.po_number} — ${res.line_count} lines`)
      void qc.invalidateQueries({ queryKey: queryKeys.procurement.predictivePlan() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'PO creation failed'),
  })

  const lines = data?.lines ?? []
  const critical = lines.filter((l) => l.priority === 'critical_restock')

  return (
    <div className="min-h-full space-y-5" style={{ background: '#F7F9FB' }}>
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Procurement · AI</p>
        <h1 className="text-2xl font-semibold flex items-center gap-2">
          <TrendingUp className="w-6 h-6 text-[#31C48D]" />
          Predictive restock
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Critical when daily velocity × lead time exceeds on-hand stock — uses optimizer signals.
        </p>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>Critical SKUs</p>
          <p className="text-2xl font-bold text-[#F06292] mt-1">{critical.length}</p>
        </div>
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>Forex slide (optimizer)</p>
          <p className="text-2xl font-bold mt-1">{Number(data?.forex_context ?? 0).toFixed(1)}%</p>
        </div>
        <div className={erpCardCls + ' flex flex-col justify-center gap-2'}>
          <input
            className="rounded-md border px-2 py-1.5 text-sm"
            placeholder="Supplier name (optional)"
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
          />
          <Button size="sm" disabled={createPo.isPending || !lines.length} onClick={() => createPo.mutate()}>
            <FileText className="w-4 h-4 mr-1" />
            Generate draft PO (60d cover)
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner size="md" />
        </div>
      ) : (
        <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#E0E3E6' }}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-[#6B7280]">
                <th className="px-4 py-2">SKU</th>
                <th className="px-4 py-2">Priority</th>
                <th className="px-4 py-2 text-right">Velocity/d</th>
                <th className="px-4 py-2 text-right">Stock</th>
                <th className="px-4 py-2 text-right">Lead×vel</th>
                <th className="px-4 py-2 text-right">60d LSU</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.sku_id} className="border-b border-[#F7F9FB]">
                  <td className="px-4 py-2">
                    <p className="font-medium">{l.brand_name}</p>
                    {l.ai_signal ? (
                      <p className="text-[10px] text-[#6B7280]">AI: {l.ai_signal}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full',
                        l.priority === 'critical_restock'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-amber-50 text-amber-800',
                      )}
                    >
                      {l.priority === 'critical_restock' ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : null}
                      {l.priority.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right font-mono">{l.daily_velocity.toFixed(2)}</td>
                  <td className="px-4 py-2 text-right font-mono">{l.current_stock_lsu.toLocaleString()}</td>
                  <td className="px-4 py-2 text-right font-mono">{l.demand_during_lead_time.toFixed(0)}</td>
                  <td className="px-4 py-2 text-right font-semibold">{Math.ceil(l.suggested_lsu_60d)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!lines.length ? (
            <p className="p-8 text-center text-[#6B7280]">No restock signals — inventory healthy.</p>
          ) : null}
        </div>
      )}

      <Button variant="outline" size="sm" onClick={() => void refetch()}>
        Refresh plan
      </Button>
    </div>
  )
}
