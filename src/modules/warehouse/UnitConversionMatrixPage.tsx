import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Grid3x3, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { supabase } from '@/lib/supabase'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls, ERP_POSITIVE } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { canManagePackingAndStockTake } from '@/modules/wholesale/roleCapabilities'

type ProductRow = {
  id: string
  brand_name: string
  units_per_pack: number | null
}

type MatrixRow = {
  id: string
  sku_id: string
  tier_rank: number
  uom_code: string
  display_label: string
  lsu_per_package: number
}

export default function UnitConversionMatrixPage() {
  const { effectiveRole } = useAuth()
  const qc = useQueryClient()
  const canManage = canManagePackingAndStockTake(effectiveRole)

  const [selectedSkuId, setSelectedSkuId] = useState('')
  const [unitsPerPack, setUnitsPerPack] = useState('')
  const [tierRank, setTierRank] = useState('1')
  const [uomCode, setUomCode] = useState('PACK')
  const [displayLabel, setDisplayLabel] = useState('Pack')
  const [lsuPerPackage, setLsuPerPackage] = useState('')

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['uom_products'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('products')
        .select('id, brand_name, units_per_pack')
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('brand_name')
        .limit(500)
      if (error) throw error
      return (data ?? []) as ProductRow[]
    },
  })

  const { data: matrix = [], isLoading: matrixLoading } = useQuery({
    queryKey: ['uom_matrix_all', selectedSkuId],
    enabled: !!selectedSkuId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('unit_conversion_matrix')
        .select('id, sku_id, tier_rank, uom_code, display_label, lsu_per_package')
        .eq('sku_id', selectedSkuId)
        .order('tier_rank')
      if (error) throw error
      return (data ?? []) as MatrixRow[]
    },
  })

  const { data: packOk } = useQuery({
    queryKey: ['sku_pack_ok', selectedSkuId],
    enabled: !!selectedSkuId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('sku_has_pack_conversion', {
        p_sku_id: selectedSkuId,
      })
      if (error) throw error
      return Boolean(data)
    },
  })

  const saveUnitsPerPack = useMutation({
    mutationFn: async () => {
      const val = Number(unitsPerPack)
      if (!selectedSkuId || !val || val <= 0) throw new Error('Enter a positive units per pack')
      const { error } = await wholesaleDb
        .from('products')
        .update({ units_per_pack: val })
        .eq('id', selectedSkuId)
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Units per pack saved')
      void qc.invalidateQueries({ queryKey: ['uom_products'] })
      void qc.invalidateQueries({ queryKey: ['sku_pack_ok', selectedSkuId] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const addTier = useMutation({
    mutationFn: async () => {
      if (!selectedSkuId) throw new Error('Select a SKU')
      const lsu = Number(lsuPerPackage)
      if (!lsu || lsu <= 0) throw new Error('LSU per package must be positive')
      const { error } = await supabase.from('unit_conversion_matrix').insert({
        sku_id: selectedSkuId,
        tier_rank: Number(tierRank),
        uom_code: uomCode.trim().toUpperCase(),
        display_label: displayLabel.trim() || uomCode,
        lsu_per_package: lsu,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('UOM tier added')
      setLsuPerPackage('')
      void qc.invalidateQueries({ queryKey: ['uom_matrix_all', selectedSkuId] })
      void qc.invalidateQueries({ queryKey: ['sku_pack_ok', selectedSkuId] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteTier = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('unit_conversion_matrix').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['uom_matrix_all', selectedSkuId] })
      void qc.invalidateQueries({ queryKey: ['sku_pack_ok', selectedSkuId] })
    },
  })

  const selectedProduct = products.find((p) => p.id === selectedSkuId)

  if (!canManage) {
    return (
      <div className={cn(erpCardCls, 'p-8 max-w-lg mx-auto text-center text-sm text-[#6B7280]')}>
        Unit matrix editing is limited to store managers and finance admins.
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 text-[#1F2937]">
      <header className={cn(erpCardCls, 'p-6')}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Grid3x3 className="w-5 h-5" style={{ color: ERP_POSITIVE }} />
          Unit conversion matrix
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Every SKU needs a known pack → LSU factor before opening balance or stock-take. Set{' '}
          <strong>units per pack</strong> and/or UOM tiers (PACK, CARTON).
        </p>
        <Link
          to="/warehouse/opening-balance"
          className="text-xs font-medium mt-2 inline-block hover:underline"
          style={{ color: ERP_POSITIVE }}
        >
          ← Opening balance registration
        </Link>
      </header>

      <section className={cn(erpCardCls, 'p-5 space-y-4')}>
        <Label>Product (SKU)</Label>
        {isLoading ? (
          <Spinner size="sm" />
        ) : (
          <select
            className="w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
            value={selectedSkuId}
            onChange={(e) => {
              setSelectedSkuId(e.target.value)
              const p = products.find((x) => x.id === e.target.value)
              setUnitsPerPack(p?.units_per_pack != null ? String(p.units_per_pack) : '')
            }}
          >
            <option value="">Select…</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.brand_name}
                {p.units_per_pack ? ` (${p.units_per_pack} LSU/pack)` : ''}
              </option>
            ))}
          </select>
        )}

        {selectedSkuId ? (
          <p
            className={cn(
              'text-xs rounded-md px-3 py-2 border',
              packOk
                ? 'border-[#31C48D]/40 bg-[#31C48D]/10 text-[#1F2937]'
                : 'border-amber-200 bg-amber-50 text-amber-900',
            )}
          >
            {packOk
              ? '✓ Pack conversion configured — stock registration allowed'
              : '⚠ No pack conversion yet — set units per pack or add a PACK tier below'}
          </p>
        ) : null}

        {selectedSkuId ? (
          <div className="grid sm:grid-cols-3 gap-3 items-end border-t border-[#E0E3E6] pt-4">
            <div className="sm:col-span-2">
              <Label>Units per pack (quick path)</Label>
              <Input
                type="number"
                min="0"
                step="1"
                className="mt-1"
                placeholder="e.g. 10 tablets per pack"
                value={unitsPerPack}
                onChange={(e) => setUnitsPerPack(e.target.value)}
              />
            </div>
            <Button
              type="button"
              disabled={saveUnitsPerPack.isPending}
              onClick={() => saveUnitsPerPack.mutate()}
            >
              Save pack size
            </Button>
          </div>
        ) : null}
      </section>

      {selectedSkuId ? (
        <section className={cn(erpCardCls, 'p-5 space-y-4')}>
          <h2 className="text-sm font-semibold">UOM tiers — {selectedProduct?.brand_name}</h2>

          {matrixLoading ? (
            <Spinner size="sm" />
          ) : matrix.length === 0 ? (
            <p className="text-sm text-[#6B7280]">No matrix rows yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-[#6B7280] border-b border-[#E0E3E6]">
                  <th className="text-left py-1">Rank</th>
                  <th className="text-left py-1">Code</th>
                  <th className="text-left py-1">Label</th>
                  <th className="text-right py-1">LSU / unit</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {matrix.map((row) => (
                  <tr key={row.id} className="border-b border-[#E0E3E6]/50">
                    <td className="py-2">{row.tier_rank}</td>
                    <td className="py-2 font-mono text-xs">{row.uom_code}</td>
                    <td className="py-2">{row.display_label}</td>
                    <td className="py-2 text-right tabular-nums">{row.lsu_per_package}</td>
                    <td className="py-2 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-red-600"
                        onClick={() => deleteTier.mutate(row.id)}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="grid sm:grid-cols-4 gap-2 border-t border-[#E0E3E6] pt-4">
            <div>
              <Label className="text-xs">Rank</Label>
              <Input className="mt-1 h-8" value={tierRank} onChange={(e) => setTierRank(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">UOM code</Label>
              <Input className="mt-1 h-8" value={uomCode} onChange={(e) => setUomCode(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Label</Label>
              <Input className="mt-1 h-8" value={displayLabel} onChange={(e) => setDisplayLabel(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">LSU per package</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                className="mt-1 h-8"
                value={lsuPerPackage}
                onChange={(e) => setLsuPerPackage(e.target.value)}
              />
            </div>
          </div>
          <Button type="button" size="sm" disabled={addTier.isPending} onClick={() => addTier.mutate()}>
            <Plus className="w-4 h-4 mr-1" />
            Add tier
          </Button>
        </section>
      ) : null}
    </div>
  )
}
