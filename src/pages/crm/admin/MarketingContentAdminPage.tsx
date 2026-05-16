import { useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/hooks/useAuth'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { ChromeExecutiveShell } from '@/modules/hife/reporting/ExecutiveChrome'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { useProductsRegistry } from '@/modules/hife/useProductsRegistry'
import Spinner from '@/components/ui/Spinner'
import { getErrorMessage } from '@/lib/utils'
import type { Database } from '@/types/database'

type Kind = Database['public']['Enums']['crm_product_marketing_kind']
type BlockRow = Database['public']['Tables']['crm_product_marketing_blocks']['Row']

const KIND_LABEL: Record<Kind, string> = {
  key_message: 'Key messages',
  clinical_evidence: 'Clinical evidence',
  objection_response: 'Objection responses',
}

export default function MarketingContentAdminPage() {
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const allowed = effectiveRole === 'admin' || effectiveRole === 'ceo'

  const { data: products = [], isLoading: loadProducts } = useProductsRegistry(allowed)

  const ltrProducts = useMemo(
    () => products.filter((p) => p.is_ltr_exclusive && p.is_active && !p.deleted_at).sort((a, b) => a.brand_name.localeCompare(b.brand_name)),
    [products],
  )

  const [productId, setProductId] = useState<string>('')
  const [kind, setKind] = useState<Kind>('key_message')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [sortOrder, setSortOrder] = useState('0')

  const blocksQ = useQuery({
    queryKey: ['crm_product_marketing_blocks', productId],
    enabled: allowed && !!productId,
    queryFn: async (): Promise<BlockRow[]> => {
      const { data, error } = await supabase
        .from('crm_product_marketing_blocks')
        .select('*')
        .eq('product_id', productId)
        .order('kind')
        .order('sort_order')
      if (error) throw error
      return (data ?? []) as BlockRow[]
    },
  })

  const addMutation = useMutation({
    mutationFn: async () => {
      const so = parseInt(sortOrder, 10)
      const { error } = await supabase.from('crm_product_marketing_blocks').insert({
        product_id: productId,
        kind,
        title: title.trim() || null,
        body: body.trim(),
        sort_order: Number.isFinite(so) ? so : 0,
      })
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Content block added.')
      setTitle('')
      setBody('')
      setSortOrder('0')
      await qc.invalidateQueries({ queryKey: ['crm_product_marketing_blocks', productId] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const delMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('crm_product_marketing_blocks').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Removed.')
      await qc.invalidateQueries({ queryKey: ['crm_product_marketing_blocks', productId] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const grouped = useMemo(() => {
    const g: Record<Kind, BlockRow[]> = {
      key_message: [],
      clinical_evidence: [],
      objection_response: [],
    }
    for (const r of blocksQ.data ?? []) {
      g[r.kind].push(r)
    }
    return g
  }, [blocksQ.data])

  if (!allowed) {
    return (
      <HifeCrmGate>
        <Navigate to="/crm" replace />
      </HifeCrmGate>
    )
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-6xl">
        <Link to="/crm/products" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white">
          <ArrowLeft className="w-4 h-4" />
          Product registry
        </Link>

        <ChromeExecutiveShell
          variant="analytics"
          eyebrow="Admin · Marketing Content Manager"
          title="CRM product messaging"
          subtitle="Attach key messages, clinical proof points, and objection handlers to each LTR SKU (products registry — referenced as crm_products in field tooling)."
        >
          <div className="flex flex-wrap gap-4 items-end">
            <div className="space-y-1.5 min-w-[240px] flex-1">
              <Label className="text-zinc-400 text-xs uppercase tracking-widest">Product</Label>
              <Select
                value={productId || undefined}
                onValueChange={(v) => {
                  setProductId(v)
                }}
              >
                <SelectTrigger className="bg-black/40 border-white/10 text-white">
                  <SelectValue placeholder={loadProducts ? 'Loading…' : 'Choose SKU'} />
                </SelectTrigger>
                <SelectContent className="bg-zinc-950 border-white/10">
                  {ltrProducts.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.brand_name}
                      {p.generic_name ? ` · ${p.generic_name}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {!productId ? (
            <p className="text-sm text-zinc-500 mt-6">Select a promoted LTR product to edit messaging layers.</p>
          ) : blocksQ.isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner size="md" />
            </div>
          ) : (
            <div className="mt-8 grid gap-6 lg:grid-cols-3">
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <div
                  key={k}
                  className="rounded-xl border border-white/[0.07] bg-black/35 p-4 shadow-inner shadow-black/40 space-y-3"
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-cyan-300/85">{KIND_LABEL[k]}</p>
                  <ul className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                    {grouped[k].length === 0 ? (
                      <li className="text-xs text-zinc-500">No entries yet.</li>
                    ) : (
                      grouped[k].map((row) => (
                        <li
                          key={row.id}
                          className="rounded-lg border border-white/[0.06] bg-white/[0.03] p-3 text-sm"
                        >
                          <div className="flex justify-between gap-2 items-start mb-1">
                            <span className="font-medium text-white text-xs">{row.title || 'Untitled'}</span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 shrink-0 text-zinc-400 hover:text-rose-300"
                              disabled={delMutation.isPending}
                              onClick={() => delMutation.mutate(row.id)}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                          <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed">{row.body}</p>
                          <p className="text-[10px] text-zinc-500 mt-2">Sort {row.sort_order}</p>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {productId ? (
            <div className="mt-10 rounded-xl border border-amber-500/20 bg-gradient-to-r from-amber-950/20 to-transparent p-5 space-y-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-amber-200/80">Add block</p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label className="text-zinc-400 text-xs">Kind</Label>
                  <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
                    <SelectTrigger className="bg-black/40 border-white/10 text-white">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                        <SelectItem key={k} value={k}>
                          {KIND_LABEL[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-zinc-400 text-xs">Sort order</Label>
                  <Input
                    type="number"
                    className="bg-black/40 border-white/10 text-white"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-zinc-400 text-xs">Title (optional)</Label>
                  <Input
                    className="bg-black/40 border-white/10 text-white"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Headline"
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                  <Label className="text-zinc-400 text-xs">Body</Label>
                  <Textarea
                    rows={4}
                    className="bg-black/40 border-white/10 text-zinc-100"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Copy for the field team…"
                  />
                </div>
              </div>
              <Button
                type="button"
                disabled={!body.trim() || addMutation.isPending}
                onClick={() => addMutation.mutate()}
                className="gap-2"
              >
                <Plus className="w-4 h-4" />
                Add to product
              </Button>
            </div>
          ) : null}
        </ChromeExecutiveShell>
      </div>
    </HifeCrmGate>
  )
}
