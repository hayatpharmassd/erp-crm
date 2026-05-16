import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { PackagePlus, Upload, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls, ERP_POSITIVE } from '@/lib/erpTheme'
import { clientRandomUUID, cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { useProductSkus } from '@/modules/invoices/useProductSkus'
import { useSkuUomTiers } from '@/modules/invoices/useSkuUomTiers'
import { canManagePackingAndStockTake } from '@/modules/wholesale/roleCapabilities'

type StagedRow = {
  key: string
  sku_id: string
  batch_number: string
  expiry_date: string
  landed_cost_per_lsu: string
  quantity: string
  uom_code: string
  notes: string
}

type RecentBatch = {
  id: string
  batch_number: string
  expiry_date: string | null
  units_on_hand_lsu: number
  received_at: string
  products: { brand_name: string } | null
}

function emptyStaged(): StagedRow {
  return {
    key: clientRandomUUID(),
    sku_id: '',
    batch_number: '',
    expiry_date: '',
    landed_cost_per_lsu: '',
    quantity: '',
    uom_code: 'PACK',
    notes: '',
  }
}

function parseCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else inQuotes = !inQuotes
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else current += ch
  }
  result.push(current.trim())
  return result
}

export default function OpeningBalancePage() {
  const { effectiveRole } = useAuth()
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const canManage = canManagePackingAndStockTake(effectiveRole)
  const { data: skus = [] } = useProductSkus()

  const [draft, setDraft] = useState<StagedRow>(emptyStaged)
  const [staged, setStaged] = useState<StagedRow[]>([])
  const [skuFilter, setSkuFilter] = useState('')

  const { data: packOk } = useQuery({
    queryKey: ['sku_pack_ok', draft.sku_id],
    enabled: !!draft.sku_id,
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('sku_has_pack_conversion', {
        p_sku_id: draft.sku_id,
      })
      if (error) throw error
      return Boolean(data)
    },
  })

  const { data: uomTiers = [] } = useSkuUomTiers(draft.sku_id || undefined)

  const { data: recentBatches = [], isLoading: recentLoading } = useQuery({
    queryKey: ['opening_balance_recent'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('stock_batches')
        .select('id, batch_number, expiry_date, units_on_hand_lsu, received_at, products(brand_name)')
        .eq('status', 'available')
        .order('received_at', { ascending: false })
        .limit(30)
      if (error) throw error
      return (data ?? []) as RecentBatch[]
    },
  })

  const skuByBrand = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of skus) m.set(s.brand_name.toLowerCase().trim(), s.id)
    return m
  }, [skus])

  const registerOne = useMutation({
    mutationFn: async (row: StagedRow) => {
      const { data, error } = await wholesaleDb.rpc('register_opening_stock_batch', {
        p_sku_id: row.sku_id,
        p_batch_number: row.batch_number.trim(),
        p_expiry_date: row.expiry_date,
        p_landed_cost_per_lsu: Number(row.landed_cost_per_lsu) || 0,
        p_quantity: Number(row.quantity),
        p_uom_code: row.uom_code || 'PACK',
        p_bin_id: null,
        p_notes: row.notes.trim() || null,
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['opening_balance_recent'] })
      void qc.invalidateQueries({ queryKey: ['reorder_stock_alerts'] })
    },
  })

  const registerBulk = useMutation({
    mutationFn: async (rows: StagedRow[]) => {
      const payload = rows.map((r) => ({
        sku_id: r.sku_id,
        batch_number: r.batch_number.trim(),
        expiry_date: r.expiry_date,
        landed_cost_per_lsu: Number(r.landed_cost_per_lsu) || 0,
        quantity: Number(r.quantity),
        uom_code: r.uom_code || 'PACK',
        notes: r.notes.trim() || null,
      }))
      const { data, error } = await wholesaleDb.rpc('register_opening_stock_batches_bulk', {
        p_rows: payload,
      })
      if (error) throw error
      return data as { imported: number; failed: number; errors: { batch_number?: string; error: string }[] }
    },
    onSuccess: (result) => {
      toast.success(`Registered ${result.imported} batch(es)${result.failed ? `, ${result.failed} failed` : ''}`)
      if (result.failed && result.errors?.length) {
        toast.error(result.errors[0]?.error ?? 'Some rows failed', { duration: 8000 })
      }
      setStaged([])
      void qc.invalidateQueries({ queryKey: ['opening_balance_recent'] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  async function addToQueue() {
    if (!draft.sku_id || !draft.batch_number.trim() || !draft.expiry_date || !draft.quantity) {
      toast.error('SKU, batch, expiry, and quantity are required')
      return
    }
    if (packOk === false) {
      toast.error('Configure pack conversion for this SKU first (UOM matrix or units per pack)')
      return
    }
    setStaged((prev) => [...prev, { ...draft, key: clientRandomUUID() }])
    setDraft(emptyStaged())
  }

  async function registerRowNow(row: StagedRow) {
    try {
      await registerOne.mutateAsync(row)
      toast.success(`Batch ${row.batch_number} registered`)
      setStaged((prev) => prev.filter((r) => r.key !== row.key))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Registration failed')
    }
  }

  function handleCsvFile(file: File) {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result ?? '')
      const lines = text.replace(/\r\n/g, '\n').trim().split('\n')
      if (lines.length < 2) {
        toast.error('CSV needs a header row and at least one data row')
        return
      }
      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'))
      const idx = (name: string) => headers.indexOf(name)
      const rows: StagedRow[] = []
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i])
        if (!cols.some(Boolean)) continue
        const brand = cols[idx('brand_name')] ?? cols[idx('sku')] ?? ''
        const skuId = cols[idx('sku_id')] ?? skuByBrand.get(brand.toLowerCase().trim()) ?? ''
        if (!skuId) continue
        rows.push({
          key: clientRandomUUID(),
          sku_id: skuId,
          batch_number: cols[idx('batch_number')] ?? cols[idx('batch')] ?? '',
          expiry_date: cols[idx('expiry_date')] ?? cols[idx('expiry')] ?? '',
          landed_cost_per_lsu: cols[idx('landed_cost')] ?? cols[idx('landed_cost_per_lsu')] ?? '0',
          quantity: cols[idx('quantity')] ?? cols[idx('qty')] ?? '',
          uom_code: cols[idx('uom_code')] ?? cols[idx('uom')] ?? 'PACK',
          notes: cols[idx('notes')] ?? 'CSV opening balance',
        })
      }
      if (!rows.length) {
        toast.error('No valid rows — include sku_id or brand_name matching products')
        return
      }
      setStaged((prev) => [...prev, ...rows])
      toast.success(`Loaded ${rows.length} row(s) — review and post`)
    }
    reader.readAsText(file)
  }

  if (!canManage) {
    return (
      <div className={cn(erpCardCls, 'p-8 max-w-lg mx-auto text-center text-sm text-[#6B7280]')}>
        Opening balance registration is limited to store managers and finance admins.
      </div>
    )
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 text-[#1F2937]">
      <header className={cn(erpCardCls, 'p-6')}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <PackagePlus className="w-5 h-5" style={{ color: ERP_POSITIVE }} />
          Stock opening balance
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Register physical inventory at go-live. Each batch creates stock and an inventory adjustment
          (reason: Opening Balance Migration). Requires pack → LSU conversion on every SKU.
        </p>
        <Link
          to="/warehouse/uom-matrix"
          className="text-xs font-medium mt-2 inline-block hover:underline"
          style={{ color: ERP_POSITIVE }}
        >
          Configure unit conversion matrix →
        </Link>
      </header>

      <section className={cn(erpCardCls, 'p-5 space-y-4')}>
        <h2 className="text-sm font-semibold">Add batch</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <Label>SKU</Label>
            <select
              className="mt-1 w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
              value={draft.sku_id}
              onChange={(e) => setDraft((d) => ({ ...d, sku_id: e.target.value }))}
            >
              <option value="">Select product…</option>
              {skus
                .filter((s) => !skuFilter || s.brand_name.toLowerCase().includes(skuFilter.toLowerCase()))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.brand_name}
                  </option>
                ))}
            </select>
            <Input
              className="mt-1 h-8 text-xs"
              placeholder="Filter products…"
              value={skuFilter}
              onChange={(e) => setSkuFilter(e.target.value)}
            />
          </div>
          <div>
            <Label>Batch number</Label>
            <Input className="mt-1" value={draft.batch_number} onChange={(e) => setDraft((d) => ({ ...d, batch_number: e.target.value }))} />
          </div>
          <div>
            <Label>Expiry date</Label>
            <Input type="date" className="mt-1" value={draft.expiry_date} onChange={(e) => setDraft((d) => ({ ...d, expiry_date: e.target.value }))} />
          </div>
          <div>
            <Label>Landed cost / LSU</Label>
            <Input
              type="number"
              step="0.0001"
              min="0"
              className="mt-1"
              value={draft.landed_cost_per_lsu}
              onChange={(e) => setDraft((d) => ({ ...d, landed_cost_per_lsu: e.target.value }))}
            />
          </div>
          <div>
            <Label>Opening qty</Label>
            <div className="flex gap-2 mt-1">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={draft.quantity}
                onChange={(e) => setDraft((d) => ({ ...d, quantity: e.target.value }))}
              />
              <select
                className="rounded-md border border-[#E0E3E6] bg-white px-2 text-sm w-24"
                value={draft.uom_code}
                onChange={(e) => setDraft((d) => ({ ...d, uom_code: e.target.value }))}
              >
                <option value="PACK">Pack</option>
                <option value="CARTON">Carton</option>
                <option value="LSU">LSU</option>
              </select>
            </div>
          </div>
        </div>

        {draft.sku_id && packOk === false ? (
          <p className="text-xs text-amber-700 flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            This SKU has no pack conversion. Set{' '}
            <Link to="/warehouse/uom-matrix" className="underline font-medium">
              units per pack
            </Link>{' '}
            before registering stock.
          </p>
        ) : null}

        {draft.sku_id && uomTiers.length > 0 ? (
          <p className="text-xs text-[#6B7280]">
            UOM tiers: {uomTiers.map((t) => `${t.uom_code}=${t.lsu_per_package} LSU`).join(' · ')}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => void addToQueue()} disabled={packOk === false}>
            Add to queue
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="w-4 h-4 mr-1" />
            Bulk CSV
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) handleCsvFile(f)
              e.target.value = ''
            }}
          />
        </div>
        <p className="text-[10px] text-[#6B7280]">
          CSV columns: brand_name or sku_id, batch_number, expiry_date, quantity, landed_cost, uom_code (optional), notes
        </p>
      </section>

      {staged.length > 0 ? (
        <section className={cn(erpCardCls, 'p-0 overflow-hidden')}>
          <div className="px-4 py-3 border-b border-[#E0E3E6] flex justify-between items-center">
            <p className="text-sm font-semibold">Queue ({staged.length})</p>
            <Button
              size="sm"
              disabled={registerBulk.isPending}
              onClick={() => registerBulk.mutate(staged)}
            >
              {registerBulk.isPending ? 'Posting…' : 'Post all'}
            </Button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-[#6B7280] border-b border-[#E0E3E6] bg-[#F7F9FB]">
                  <th className="text-left p-2">SKU</th>
                  <th className="text-left p-2">Batch</th>
                  <th className="text-left p-2">Expiry</th>
                  <th className="text-right p-2">Qty</th>
                  <th className="text-right p-2">Cost/LSU</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {staged.map((row) => {
                  const sku = skus.find((s) => s.id === row.sku_id)
                  return (
                    <tr key={row.key} className="border-b border-[#E0E3E6]/60">
                      <td className="p-2">{sku?.brand_name ?? row.sku_id.slice(0, 8)}</td>
                      <td className="p-2 font-mono text-xs">{row.batch_number}</td>
                      <td className="p-2">{row.expiry_date}</td>
                      <td className="p-2 text-right tabular-nums">
                        {row.quantity} {row.uom_code}
                      </td>
                      <td className="p-2 text-right tabular-nums">{row.landed_cost_per_lsu || '0'}</td>
                      <td className="p-2 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          disabled={registerOne.isPending}
                          onClick={() => void registerRowNow(row)}
                        >
                          Post
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className={cn(erpCardCls, 'p-5')}>
        <h2 className="text-sm font-semibold mb-3">Recently registered batches</h2>
        {recentLoading ? (
          <Spinner size="md" />
        ) : recentBatches.length === 0 ? (
          <p className="text-sm text-[#6B7280]">No batches yet.</p>
        ) : (
          <ul className="divide-y divide-[#E0E3E6] text-sm">
            {recentBatches.map((b) => (
              <li key={b.id} className="py-2 flex justify-between gap-2">
                <span>
                  <span className="font-medium">{b.products?.brand_name ?? 'SKU'}</span>
                  <span className="text-[#6B7280]"> · {b.batch_number}</span>
                </span>
                <span className="tabular-nums text-[#6B7280]">
                  {Number(b.units_on_hand_lsu).toLocaleString()} LSU
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
