import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ClipboardList, Plus, CheckCircle2 } from 'lucide-react'
import ExportMenu from '@/components/export/ExportMenu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls } from '@/lib/erpTheme'
import { cn, formatDate } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { useProductSkus } from '@/modules/invoices/useProductSkus'
import { canManagePackingAndStockTake } from '@/modules/wholesale/roleCapabilities'
import WarehouseQtyDisplay from './WarehouseQtyDisplay'

interface StockTakeRow {
  id: string
  take_number: string
  status: string
  counted_at: string
  posted_at: string | null
  notes: string | null
  warehouse_bins: { code: string } | null
}

interface StockTakeLineExport {
  id: string
  sku_id: string
  system_qty_lsu: number
  counted_qty_lsu: number
  variance_qty_lsu: number
  notes: string | null
  products: { brand_name?: string } | null
}

interface TakeLineDraft {
  id?: string
  sku_id: string
  batch_id: string
  system_qty_lsu: number
  counted_qty_entered: number
  count_uom_code: string
  notes: string
}

function emptyLine(): TakeLineDraft {
  return {
    sku_id: '',
    batch_id: '',
    system_qty_lsu: 0,
    counted_qty_entered: 0,
    count_uom_code: 'PACK',
    notes: '',
  }
}

export default function PhysicalStockTakePage() {
  const { effectiveRole, user } = useAuth()
  const qc = useQueryClient()
  const canManage = canManagePackingAndStockTake(effectiveRole)
  const { data: skus = [] } = useProductSkus()

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [takeNumber, setTakeNumber] = useState('')
  const [binId, setBinId] = useState('')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<TakeLineDraft[]>([emptyLine()])

  const { data: bins = [] } = useQuery({
    queryKey: ['warehouse_bins'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb.from('warehouse_bins').select('id, code').order('code')
      if (error) throw error
      return (data ?? []) as { id: string; code: string }[]
    },
  })

  const { data: takes = [], isLoading } = useQuery({
    queryKey: ['physical_stock_takes'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('physical_stock_takes')
        .select('id, take_number, status, counted_at, posted_at, notes, warehouse_bins(code)')
        .order('counted_at', { ascending: false })
        .limit(50)
      if (error) throw error
      return (data ?? []) as StockTakeRow[]
    },
  })

  const selected = takes.find((t) => t.id === selectedId) ?? null

  const { data: existingLines = [], isLoading: linesLoading } = useQuery({
    queryKey: ['physical_stock_take_lines', selectedId],
    enabled: !!selectedId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('physical_stock_take_lines')
        .select('id, sku_id, batch_id, system_qty_lsu, counted_qty_lsu, variance_qty_lsu, notes, products(brand_name)')
        .eq('stock_take_id', selectedId!)
        .order('id')
      if (error) throw error
      return (data ?? []) as StockTakeLineExport[]
    },
  })

  const createTake = useMutation({
    mutationFn: async () => {
      if (!takeNumber.trim()) throw new Error('Take number required')
      const { data, error } = await wholesaleDb
        .from('physical_stock_takes')
        .insert({
          take_number: takeNumber.trim(),
          bin_id: binId || null,
          notes: notes.trim() || null,
          counted_by: user?.id ?? null,
          status: 'open',
        })
        .select('id')
        .single()
      if (error) throw error
      const takeId = (data as { id: string }).id

      const valid = lines.filter((l) => l.sku_id)
      if (valid.length) {
        const { error: lineErr } = await wholesaleDb.from('physical_stock_take_lines').insert(
          valid.map((l) => ({
            stock_take_id: takeId,
            sku_id: l.sku_id,
            batch_id: l.batch_id || null,
            system_qty_lsu: l.system_qty_lsu,
            counted_qty_entered: l.counted_qty_entered,
            counted_qty_lsu: l.counted_qty_entered,
            count_uom_code: l.count_uom_code,
            notes: l.notes.trim() || null,
          })),
        )
        if (lineErr) throw lineErr
      }
      return takeId
    },
    onSuccess: (id) => {
      toast.success('Stock-take created')
      setShowCreate(false)
      setTakeNumber('')
      setBinId('')
      setNotes('')
      setLines([emptyLine()])
      qc.invalidateQueries({ queryKey: ['physical_stock_takes'] })
      setSelectedId(id)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Create failed'),
  })

  const postTake = useMutation({
    mutationFn: async (takeId: string) => {
      const { data, error } = await wholesaleDb.rpc('post_physical_stock_take', {
        p_stock_take_id: takeId,
      })
      if (error) throw error
      return data as {
        lines_posted?: number
        batches_touched?: number
        adjustments_logged?: number
      }
    },
    onSuccess: (result) => {
      toast.success(
        `Stock-take posted — ${result?.lines_posted ?? 0} line(s), ${result?.batches_touched ?? 0} batch(es), ${result?.adjustments_logged ?? 0} audit log(s)`,
      )
      qc.invalidateQueries({ queryKey: ['physical_stock_takes'] })
      qc.invalidateQueries({ queryKey: ['physical_stock_take_lines', selectedId] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Post failed'),
  })

  async function loadSystemQty(skuId: string, index: number) {
    if (!skuId) return
    const { data } = await wholesaleDb
      .from('stock_batches')
      .select('units_on_hand_lsu')
      .eq('sku_id', skuId)
      .eq('status', 'available')
    const total = ((data ?? []) as { units_on_hand_lsu: number }[]).reduce(
      (s, b) => s + Number(b.units_on_hand_lsu),
      0,
    )
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, system_qty_lsu: total } : l)))
  }

  function updateLine(index: number, patch: Partial<TakeLineDraft>) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  }

  if (!canManage) {
    return (
      <div className={cn(erpCardCls, 'p-8 max-w-lg mx-auto text-center text-sm text-[#6B7280]')}>
        Physical stock-take is limited to store managers and finance admins.
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto text-[#1F2937]">
      <header className={cn(erpCardCls, 'p-6 flex flex-wrap items-start justify-between gap-3')}>
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-[#31C48D]" />
            Physical stock-take
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            Count in packs or cartons — posting converts to LSU (pack × units_per_pack) and logs inventory adjustments.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <ExportMenu
            disabled={!existingLines.length}
            getExportData={() => {
              if (!selected) return null
              return {
                title: `Stock-take ${selected.take_number}`,
                subtitle: selected.status,
                filenameBase: `stock-take-${selected.take_number}`,
                headers: ['SKU', 'System LSU', 'Counted LSU', 'Variance LSU', 'Notes'],
                rows: existingLines.map((line: StockTakeLineExport) => {
                  const p = line.products as { brand_name?: string } | null
                  return [
                    p?.brand_name ?? line.sku_id,
                    line.system_qty_lsu,
                    line.counted_qty_lsu,
                    line.variance_qty_lsu,
                    line.notes ?? '',
                  ]
                }),
                audit: {
                  tableName: 'physical_stock_take_lines',
                  module: 'ERP' as const,
                  resourceLabel: 'Stock-take export',
                  recordIds: existingLines.map((line: StockTakeLineExport) => line.id),
                },
              }
            }}
          />
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="w-4 h-4 mr-1" />
            New count
          </Button>
        </div>
      </header>

      {showCreate ? (
        <div className={cn(erpCardCls, 'p-4 space-y-4')}>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <Label>Take #</Label>
              <Input value={takeNumber} onChange={(e) => setTakeNumber(e.target.value)} className="mt-1" placeholder="ST-2026-001" />
            </div>
            <div>
              <Label>Bin (optional)</Label>
              <select
                className="mt-1 w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
                value={binId}
                onChange={(e) => setBinId(e.target.value)}
              >
                <option value="">All / floor</option>
                {bins.map((b) => (
                  <option key={b.id} value={b.id}>{b.code}</option>
                ))}
              </select>
            </div>
            <div>
              <Label>Notes</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1" />
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase text-[#6B7280]">Count lines</p>
            {lines.map((line, i) => (
              <div key={i} className="grid sm:grid-cols-5 gap-2 rounded border p-2 bg-white text-sm">
                <div className="sm:col-span-2">
                  <label className="text-[10px] text-[#6B7280]">SKU</label>
                  <select
                    value={line.sku_id}
                    onChange={(e) => {
                      updateLine(i, { sku_id: e.target.value })
                      void loadSystemQty(e.target.value, i)
                    }}
                    className="mt-0.5 w-full rounded border px-2 py-1.5"
                  >
                    <option value="">Select…</option>
                    {skus.map((s) => (
                      <option key={s.id} value={s.id}>{s.brand_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-[#6B7280]">System on hand</label>
                  <div className="mt-1 min-h-[2rem] flex items-center">
                    {line.sku_id ? (
                      <WarehouseQtyDisplay skuId={line.sku_id} quantityLsu={line.system_qty_lsu} />
                    ) : (
                      <span className="text-xs text-[#6B7280]">—</span>
                    )}
                  </div>
                </div>
                <div>
                  <label className="text-[10px] text-[#6B7280]">Count UOM</label>
                  <select
                    value={line.count_uom_code}
                    onChange={(e) => updateLine(i, { count_uom_code: e.target.value })}
                    className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5"
                  >
                    <option value="PACK">Packs</option>
                    <option value="CARTON">Cartons</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-[#6B7280]">Counted qty</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={line.counted_qty_entered || ''}
                    onChange={(e) => {
                      const v = Math.floor(parseFloat(e.target.value) || 0)
                      updateLine(i, { counted_qty_entered: v })
                    }}
                    className="mt-0.5 w-full rounded border border-[#E0E3E6] px-2 py-1.5"
                  />
                </div>
                <div className="flex items-end text-xs text-[#6B7280]">
                  Hover quantities for pharmacist LSU detail
                </div>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setLines((p) => [...p, emptyLine()])}>
              Add line
            </Button>
          </div>

          <Button size="sm" disabled={createTake.isPending} onClick={() => createTake.mutate()}>
            {createTake.isPending ? 'Saving…' : 'Create open take'}
          </Button>
        </div>
      ) : null}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className={cn(erpCardCls, 'overflow-hidden')}>
          {isLoading ? (
            <div className="p-8 flex justify-center"><Spinner size="md" /></div>
          ) : takes.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#6B7280]">No stock-takes yet.</p>
          ) : (
            <div className="divide-y divide-[#E0E3E6]">
              {takes.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedId(t.id)}
                  className={cn(
                    'w-full text-left px-4 py-3 hover:bg-[#F7F9FB]',
                    selectedId === t.id && 'bg-[#31C48D]/10',
                  )}
                >
                  <p className="text-sm font-medium">{t.take_number}</p>
                  <p className="text-xs text-[#6B7280]">
                    {formatDate(t.counted_at)} · {t.warehouse_bins?.code ?? 'Floor'} ·{' '}
                    <span className="capitalize">{t.status}</span>
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={cn(erpCardCls, 'p-4')}>
          {!selected ? (
            <p className="text-sm text-[#6B7280] text-center py-8">Select a stock-take to view lines.</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 mb-4">
                <div>
                  <p className="font-medium">{selected.take_number}</p>
                  <p className="text-xs text-[#6B7280] capitalize">{selected.status}</p>
                </div>
                {selected.status === 'open' ? (
                  <Button
                    size="sm"
                    disabled={postTake.isPending || !existingLines.length}
                    onClick={() => postTake.mutate(selected.id)}
                  >
                    <CheckCircle2 className="w-4 h-4 mr-1" />
                    Post take
                  </Button>
                ) : null}
              </div>

              {linesLoading ? (
                <Spinner size="sm" />
              ) : existingLines.length === 0 ? (
                <p className="text-xs text-[#6B7280]">No count lines recorded.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-[#6B7280]">
                      <th className="text-left pb-1">SKU</th>
                      <th className="text-right pb-1">System</th>
                      <th className="text-right pb-1">Counted</th>
                      <th className="text-right pb-1">Variance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {existingLines.map((row) => (
                      <tr key={row.id} className="border-t border-[#E0E3E6]">
                        <td className="py-1">
                          {(row.products as { brand_name?: string } | null)?.brand_name ?? String(row.sku_id).slice(0, 8)}
                        </td>
                        <td className="py-1 text-right">
                          <WarehouseQtyDisplay
                            skuId={String(row.sku_id)}
                            quantityLsu={Number(row.system_qty_lsu)}
                          />
                        </td>
                        <td className="py-1 text-right">
                          <WarehouseQtyDisplay
                            skuId={String(row.sku_id)}
                            quantityLsu={Number(row.counted_qty_lsu)}
                          />
                        </td>
                        <td
                          className={cn(
                            'py-1 text-right font-medium',
                            Number(row.variance_qty_lsu) < 0 ? 'text-red-600' : Number(row.variance_qty_lsu) > 0 ? 'text-emerald-700' : '',
                          )}
                        >
                          <WarehouseQtyDisplay
                            skuId={String(row.sku_id)}
                            quantityLsu={Number(row.variance_qty_lsu)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
