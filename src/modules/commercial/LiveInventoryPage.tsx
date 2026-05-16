import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Package, Search, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Spinner from '@/components/ui/Spinner'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import Modal from '@/components/ui/Modal'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls, erpMetricLabelCls, ERP_RECEIVABLES } from '@/lib/erpTheme'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import { cn, formatCurrency, formatDate } from '@/lib/utils'

type LiveSummary = {
  total_stock_value: number
  total_skus: number
  total_lsu: number
  expiring_30_days_lsu: number
  expiring_60_days_lsu: number
  expiring_90_days_lsu: number
  expiring_30_sku_count: number
}

type LiveProduct = {
  sku_id: string
  brand_name: string
  regulatory_status?: string | null
  category_code: string
  category_label: string
  total_lsu_on_hand: number
  units_per_pack: number
  total_packs_on_hand: number
  avg_landed_cost_per_lsu: number
  stock_value: number
  nearest_expiry: string | null
}

type StockBatchRow = {
  id: string
  batch_number: string
  expiry_date: string | null
  units_on_hand_lsu: number
  landed_cost_unit: number | null
}

function useLiveInventory(search: string) {
  return useQuery({
    queryKey: ['live_inventory', search],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_live_inventory_dashboard', {
        p_search: search.trim() || null,
      })
      if (error) throw error
      const payload = data as { summary?: LiveSummary; products?: LiveProduct[] }
      return {
        summary: payload?.summary ?? {
          total_stock_value: 0,
          total_skus: 0,
          total_lsu: 0,
          expiring_30_days_lsu: 0,
          expiring_60_days_lsu: 0,
          expiring_90_days_lsu: 0,
          expiring_30_sku_count: 0,
        },
        products: (payload?.products ?? []) as LiveProduct[],
      }
    },
  })
}

function BatchesModal({ skuId, label, onClose }: { skuId: string; label: string; onClose: () => void }) {
  const { data: batches = [], isLoading } = useQuery({
    queryKey: ['sku_batches', skuId],
    queryFn: async (): Promise<StockBatchRow[]> => {
      const { data, error } = await wholesaleDb
        .from('stock_batches')
        .select('id, batch_number, expiry_date, units_on_hand_lsu, landed_cost_unit')
        .eq('sku_id', skuId)
        .eq('status', 'available')
        .gt('units_on_hand_lsu', 0)
        .order('expiry_date', { ascending: true })
      if (error) throw error
      return (data ?? []) as StockBatchRow[]
    },
  })

  return (
    <Modal title={`Batches — ${label}`} onClose={onClose} wide>
      {isLoading ? (
        <div className="flex justify-center py-8"><Spinner /></div>
      ) : batches.length === 0 ? (
        <p className="text-sm text-[#6B7280]">No available batches for this SKU.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Batch #</TableHead>
              <TableHead>Expiry</TableHead>
              <TableHead className="text-right">LSU on hand</TableHead>
              <TableHead className="text-right">Landed / LSU</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.map((b) => (
              <TableRow key={b.id}>
                <TableCell className="font-mono text-xs">{b.batch_number}</TableCell>
                <TableCell className="text-xs">{b.expiry_date ? formatDate(b.expiry_date) : '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{b.units_on_hand_lsu}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {b.landed_cost_unit != null ? formatCurrency(b.landed_cost_unit, 'USD') : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Modal>
  )
}

export default function LiveInventoryPage() {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [batchSku, setBatchSku] = useState<{ id: string; label: string } | null>(null)

  const debounceRef = useMemo(() => {
    let t: ReturnType<typeof setTimeout>
    return (v: string) => {
      clearTimeout(t)
      t = setTimeout(() => setDebounced(v), 280)
    }
  }, [])

  const { data, isLoading } = useLiveInventory(debounced)
  const summary = data?.summary
  const products = data?.products ?? []

  return (
    <div className="space-y-5" style={{ background: '#F7F9FB', minHeight: '100%' }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Commercial</p>
          <h1 className="text-xl font-semibold text-[#1F2937] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#31C48D]" />
            Live inventory command center
          </h1>
          <p className="text-sm text-[#6B7280] mt-1 max-w-xl">
            Real-time stock value, expiry risk, and pack-level on-hand — FEFO-ready for fast sales.
          </p>
        </div>
        <Link to="/sales/quick-invoice">
          <Button size="sm" className="bg-[#31C48D] hover:bg-[#2aa87a] text-white">
            Fast-sale POS
          </Button>
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>Total stock value</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#1F2937]">
            {formatCurrency(summary?.total_stock_value ?? 0, 'USD')}
          </p>
          <p className="text-[10px] text-[#6B7280] mt-1">{summary?.total_skus ?? 0} SKUs · {summary?.total_lsu ?? 0} LSU</p>
        </div>
        <div className={cn(erpCardCls, 'border-l-[3px]')} style={{ borderLeftColor: ERP_RECEIVABLES }}>
          <p className={erpMetricLabelCls}>Expiring ≤ 30 days</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums" style={{ color: ERP_RECEIVABLES }}>
            {summary?.expiring_30_days_lsu ?? 0}
          </p>
          <p className="text-[10px] text-[#6B7280] mt-1">{summary?.expiring_30_sku_count ?? 0} SKU(s) at risk</p>
        </div>
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>Expiring ≤ 60 days</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-amber-600">{summary?.expiring_60_days_lsu ?? 0} LSU</p>
        </div>
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>Expiring ≤ 90 days</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-[#6B7280]">{summary?.expiring_90_days_lsu ?? 0} LSU</p>
        </div>
      </div>

      <div className="rounded-xl border bg-white p-4 shadow-sm" style={{ borderColor: '#E0E3E6' }}>
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-[#6B7280]" />
            <Input
              placeholder="Search SKU, ATC, generic…"
              className="pl-9"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                debounceRef(e.target.value)
              }}
            />
          </div>
          <span className="text-xs text-[#6B7280]">{products.length} product(s)</span>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-12"><Spinner size="md" /></div>
        ) : products.length === 0 ? (
          <p className="text-sm text-center text-[#6B7280] py-10">No stock on hand matches your search.</p>
        ) : (
          <div className="overflow-x-auto max-h-[calc(100vh-22rem)] overflow-y-auto">
            <Table className="text-xs pharma-dense-grid">
              <TableHeader>
                <TableRow className="h-8">
                  <TableHead>SKU</TableHead>
                  <TableHead>Regulatory</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Packs on hand</TableHead>
                  <TableHead className="text-right">Avg landed / LSU</TableHead>
                  <TableHead className="text-right">Stock value</TableHead>
                  <TableHead>Nearest expiry</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p) => (
                  <TableRow key={p.sku_id} className="h-9">
                    <TableCell className="font-medium max-w-[180px] truncate">{p.brand_name}</TableCell>
                    <TableCell>
                      <RegulatoryStatusBadge status={p.regulatory_status} />
                    </TableCell>
                    <TableCell>
                      <span className="text-[#6B7280]">{p.category_label}</span>
                      <span className="ml-1 font-mono text-[10px] text-[#9CA3AF]">{p.category_code}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{p.total_packs_on_hand}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrency(p.avg_landed_cost_per_lsu, 'USD')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(p.stock_value, 'USD')}</TableCell>
                    <TableCell className={cn(
                      'text-xs',
                      p.nearest_expiry && new Date(p.nearest_expiry) <= new Date(Date.now() + 30 * 86400000)
                        ? 'text-[#F06292] font-medium'
                        : 'text-[#6B7280]',
                    )}>
                      {p.nearest_expiry ? formatDate(p.nearest_expiry) : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-[10px] px-2"
                          asChild
                        >
                          <Link to={`/warehouse/stock-take?sku=${p.sku_id}`}>
                            <SlidersHorizontal className="w-3 h-3 mr-1" />
                            Adjust
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-[10px] px-2 text-[#31C48D]"
                          onClick={() => setBatchSku({ id: p.sku_id, label: p.brand_name })}
                        >
                          Batches
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {batchSku ? (
        <BatchesModal skuId={batchSku.id} label={batchSku.label} onClose={() => setBatchSku(null)} />
      ) : null}
    </div>
  )
}
