import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '../../hooks/useAuth'
import { effectiveAppRole } from '../../core/custody/custodyAccess'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import { formatLtrReferenceUsd } from '../../modules/hife/ltrDisplay'
import { useLtrProducts } from '../../modules/hife/useLtrProducts'
import { useProductsRegistry } from '../../modules/hife/useProductsRegistry'
import {
  SEEDING_CATEGORIES_ORDER,
  SEEDING_CATEGORY_LABELS,
  type SeedingProductCategory,
} from '../../modules/hife/seedingTypes'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import { getErrorMessage } from '@/lib/utils'
import type { Product } from '../../types'
import Spinner from '@/components/ui/Spinner'
import Badge from '@/components/ui/Badge'

const selectCls =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function parseMoney(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export default function CrmProductsRegistryPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const canManageRegistry = effectiveRole === 'admin' || effectiveRole === 'ceo'

  const { data: fullCatalog = [], isLoading: loadFull } = useProductsRegistry(canManageRegistry)
  const { data: ltrCatalog = [], isLoading: loadLtr } = useLtrProducts()

  const rows = canManageRegistry ? fullCatalog : ltrCatalog
  const loading = canManageRegistry ? loadFull : loadLtr

  const [brandName, setBrandName] = useState('')
  const [genericName, setGenericName] = useState('')
  const [isLtrExclusive, setIsLtrExclusive] = useState(true)
  const [seedingCategory, setSeedingCategory] = useState<SeedingProductCategory | ''>('cosmetics_skincare')
  const [targetRetail, setTargetRetail] = useState('')
  const [minWholesale, setMinWholesale] = useState('')
  const [isActiveNew, setIsActiveNew] = useState(true)

  const [editing, setEditing] = useState<Product | null>(null)

  const invalidateProductQueries = async () => {
    await qc.invalidateQueries({ queryKey: queryKeys.hife.productsRegistry() })
    await qc.invalidateQueries({ queryKey: queryKeys.hife.ltrProducts() })
  }

  const addProduct = useMutation({
    mutationFn: async () => {
      const b = brandName.trim()
      if (!b) throw new Error('Brand name is required.')
      const { error } = await supabase.from('products').insert({
        brand_name: b,
        generic_name: genericName.trim() || null,
        is_ltr_exclusive: isLtrExclusive,
        seeding_category: seedingCategory || null,
        target_retail_price: parseMoney(targetRetail),
        min_wholesale_price: parseMoney(minWholesale),
        is_active: isActiveNew,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      setBrandName('')
      setGenericName('')
      setIsLtrExclusive(true)
      setSeedingCategory('cosmetics_skincare')
      setTargetRetail('')
      setMinWholesale('')
      setIsActiveNew(true)
      await invalidateProductQueries()
      toast.success('Product added to registry.')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const saveEdit = useMutation({
    mutationFn: async (p: Product) => {
      const { error } = await supabase
        .from('products')
        .update({
          brand_name: p.brand_name.trim(),
          generic_name: p.generic_name?.trim() || null,
          is_ltr_exclusive: p.is_ltr_exclusive,
          seeding_category: p.seeding_category,
          target_retail_price: p.target_retail_price,
          min_wholesale_price: p.min_wholesale_price,
          is_active: p.is_active,
        })
        .eq('id', p.id)
      if (error) throw error
    },
    onSuccess: async () => {
      setEditing(null)
      await invalidateProductQueries()
      toast.success('Product updated.')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  return (
    <HifeCrmGate>
      <div className="space-y-8 max-w-5xl">
        <Link to="/crm" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-4 h-4" />
          HIFE CRM
        </Link>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Product registry</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {canManageRegistry
              ? 'Reference price list and LTR flags — independent of daily wholesale ERP pricing. Field CRM surfaces only use rows marked exclusive LTR and active.'
              : 'Exclusive Local Technical Representative SKUs available in battlecards, commitments, pharmacy profiles, and the seeding tracker.'}
          </p>
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : null}

        {canManageRegistry ? (
          <section className="rounded-xl border border-border bg-card p-4 space-y-4">
            <h2 className="text-sm font-semibold">Add product</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="new-brand">Brand name</Label>
                <Input id="new-brand" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Promoted brand" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="new-generic">Generic / INN (optional)</Label>
                <Input id="new-generic" value={genericName} onChange={(e) => setGenericName(e.target.value)} />
              </div>
              <div className="flex items-center gap-2 sm:col-span-2">
                <input
                  id="new-ltr"
                  type="checkbox"
                  className="h-4 w-4 rounded border-border"
                  checked={isLtrExclusive}
                  onChange={(e) => setIsLtrExclusive(e.target.checked)}
                />
                <Label htmlFor="new-ltr" className="font-normal cursor-pointer">
                  Exclusive LTR (visible in HIFE CRM pickers)
                </Label>
              </div>
              <div className="space-y-1.5">
                <Label>Seeding category</Label>
                <select
                  className={selectCls}
                  value={seedingCategory}
                  onChange={(e) => setSeedingCategory(e.target.value as SeedingProductCategory | '')}
                >
                  <option value="">—</option>
                  {SEEDING_CATEGORIES_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {SEEDING_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="new-active"
                  type="checkbox"
                  className="h-4 w-4 rounded border-border"
                  checked={isActiveNew}
                  onChange={(e) => setIsActiveNew(e.target.checked)}
                />
                <Label htmlFor="new-active" className="font-normal cursor-pointer">
                  Active
                </Label>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-retail">Target retail (USD)</Label>
                <Input
                  id="new-retail"
                  type="number"
                  step="0.01"
                  min={0}
                  value={targetRetail}
                  onChange={(e) => setTargetRetail(e.target.value)}
                  placeholder="Reference shelf price"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-min">Min wholesale (USD)</Label>
                <Input
                  id="new-min"
                  type="number"
                  step="0.01"
                  min={0}
                  value={minWholesale}
                  onChange={(e) => setMinWholesale(e.target.value)}
                  placeholder="Reference floor"
                />
              </div>
            </div>
            <Button type="button" onClick={() => addProduct.mutate()} disabled={addProduct.isPending}>
              {addProduct.isPending ? 'Saving…' : 'Add to registry'}
            </Button>
          </section>
        ) : null}

        {editing && canManageRegistry ? (
          <section className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-4">
            <h2 className="text-sm font-semibold">Edit {editing.brand_name}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Brand name</Label>
                <Input
                  value={editing.brand_name}
                  onChange={(e) => setEditing({ ...editing, brand_name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Generic / INN</Label>
                <Input
                  value={editing.generic_name ?? ''}
                  onChange={(e) => setEditing({ ...editing, generic_name: e.target.value || null })}
                />
              </div>
              <div className="flex items-center gap-2 sm:col-span-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border"
                  checked={editing.is_ltr_exclusive}
                  onChange={(e) => setEditing({ ...editing, is_ltr_exclusive: e.target.checked })}
                />
                <span className="text-sm">Exclusive LTR</span>
              </div>
              <div className="space-y-1.5">
                <Label>Seeding category</Label>
                <select
                  className={selectCls}
                  value={editing.seeding_category ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      seeding_category: e.target.value ? e.target.value : null,
                    })
                  }
                >
                  <option value="">—</option>
                  {SEEDING_CATEGORIES_ORDER.map((c) => (
                    <option key={c} value={c}>
                      {SEEDING_CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-border"
                  checked={editing.is_active}
                  onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
                />
                <span className="text-sm">Active</span>
              </div>
              <div className="space-y-1.5">
                <Label>Target retail (USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={editing.target_retail_price != null ? String(editing.target_retail_price) : ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      target_retail_price: parseMoney(e.target.value),
                    })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Min wholesale (USD)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min={0}
                  value={editing.min_wholesale_price != null ? String(editing.min_wholesale_price) : ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      min_wholesale_price: parseMoney(e.target.value),
                    })
                  }
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => saveEdit.mutate(editing)} disabled={saveEdit.isPending}>
                {saveEdit.isPending ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </section>
        ) : null}

        <section className="rounded-xl border border-border bg-card overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-muted/30">
            <h2 className="text-sm font-semibold">{canManageRegistry ? 'Full catalog' : 'Exclusive LTR catalog'}</h2>
          </div>
          {rows.length === 0 && !loading ? (
            <p className="text-sm text-muted-foreground p-4">No products yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[860px]">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase">
                    <th className="px-3 py-2 font-medium">Brand</th>
                    <th className="px-3 py-2 font-medium">Generic</th>
                    {canManageRegistry ? <th className="px-3 py-2 font-medium">LTR</th> : null}
                    <th className="px-3 py-2 font-medium">Seeding</th>
                    <th className="px-3 py-2 font-medium">Target retail</th>
                    <th className="px-3 py-2 font-medium">Min wholesale</th>
                    {canManageRegistry ? <th className="px-3 py-2 font-medium">Active</th> : null}
                    {canManageRegistry ? <th className="px-3 py-2 font-medium w-[7rem]" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-border/70 last:border-0 align-top">
                      <td className="px-3 py-2 font-semibold">
                        <Link
                          to={`/crm/products/${r.id}`}
                          className="text-primary hover:underline"
                        >
                          {r.brand_name}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">{r.generic_name ?? '—'}</td>
                      {canManageRegistry ? (
                        <td className="px-3 py-2">
                          {r.is_ltr_exclusive ? (
                            <Badge label="LTR" variant="green" />
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-3 py-2 text-xs">
                        {r.seeding_category ? SEEDING_CATEGORY_LABELS[r.seeding_category as SeedingProductCategory] : '—'}
                      </td>
                      <td className="px-3 py-2 text-xs">{formatLtrReferenceUsd(r.target_retail_price)}</td>
                      <td className="px-3 py-2 text-xs">{formatLtrReferenceUsd(r.min_wholesale_price)}</td>
                      {canManageRegistry ? (
                        <td className="px-3 py-2">{r.is_active ? <Badge label="Yes" variant="green" /> : <Badge label="No" variant="gray" />}</td>
                      ) : null}
                      {canManageRegistry ? (
                        <td className="px-3 py-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-xs h-8"
                            onClick={() => navigate(`/crm/products/${r.id}`)}
                          >
                            Open
                          </Button>
                          <Button type="button" variant="ghost" size="sm" className="text-xs h-8" onClick={() => setEditing({ ...r })}>
                            Quick edit
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </HifeCrmGate>
  )
}
