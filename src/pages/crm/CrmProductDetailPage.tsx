import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Stethoscope } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import ProductTalkingPointsPanel from '@/components/products/ProductTalkingPointsPanel'
import Badge from '@/components/ui/Badge'
import Spinner from '@/components/ui/Spinner'
import HifeCrmGate from '@/modules/hife/HifeCrmGate'
import { formatLtrReferenceUsd } from '@/modules/hife/ltrDisplay'
import { useProductDetail, type ProductDetail } from '@/modules/hife/useProductDetail'
import { productTalkingPoints } from '@/lib/productTalkingPoints'
import { useAuth } from '@/hooks/useAuth'
import { effectiveAppRole } from '@/core/custody/custodyAccess'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import { getErrorMessage } from '@/lib/utils'
import {
  SEEDING_CATEGORY_LABELS,
  type SeedingProductCategory,
} from '@/modules/hife/seedingTypes'

const MED_REP_ROLES = new Set(['sales_representative', 'marketing_representative'])

function emptyToNull(v: string): string | null {
  const t = v.trim()
  return t.length > 0 ? t : null
}

export default function CrmProductDetailPage() {
  const { productId } = useParams<{ productId: string }>()
  const qc = useQueryClient()
  const { profile, role, session } = useAuth()
  const effectiveRole = useMemo(() => effectiveAppRole(profile, role, session), [profile, role, session])
  const canManage = effectiveRole === 'admin' || effectiveRole === 'ceo'
  const defaultDetailing = MED_REP_ROLES.has(effectiveRole ?? '')

  const { data: product, isLoading, error } = useProductDetail(productId)
  const [detailingView, setDetailingView] = useState(defaultDetailing)
  const [editDraft, setEditDraft] = useState<ProductDetail | null>(null)

  const draft = editDraft ?? product
  const points = useMemo(() => (product ? productTalkingPoints(product) : []), [product])

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: queryKeys.hife.productDetail(productId ?? '') })
    await qc.invalidateQueries({ queryKey: queryKeys.hife.productsRegistry() })
    await qc.invalidateQueries({ queryKey: queryKeys.hife.ltrProducts() })
  }

  const saveDetailing = useMutation({
    mutationFn: async (p: ProductDetail) => {
      const { error: err } = await supabase
        .from('products')
        .update({
          feature_1: emptyToNull(p.feature_1 ?? ''),
          benefit_1: emptyToNull(p.benefit_1 ?? ''),
          feature_2: emptyToNull(p.feature_2 ?? ''),
          benefit_2: emptyToNull(p.benefit_2 ?? ''),
          feature_3: emptyToNull(p.feature_3 ?? ''),
          benefit_3: emptyToNull(p.benefit_3 ?? ''),
        })
        .eq('id', p.id)
      if (err) throw err
    },
    onSuccess: async () => {
      setEditDraft(null)
      await invalidate()
      toast.success('Detailing copy saved.')
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const patchField = (key: keyof ProductDetail, value: string) => {
    if (!draft) return
    setEditDraft({ ...draft, [key]: value })
  }

  return (
    <HifeCrmGate>
      <div className="space-y-6 max-w-3xl">
        <Link
          to="/crm/products"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          Product registry
        </Link>

        {isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : null}

        {error ? <p className="text-sm text-destructive">{error.message}</p> : null}

        {product && draft ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <h1 className="text-2xl font-semibold tracking-tight">{product.brand_name}</h1>
                  {product.is_ltr_exclusive ? <Badge label="LTR" variant="green" /> : null}
                  {!detailingView ? (
                    <RegulatoryStatusBadge status={product.regulatory_status} />
                  ) : null}
                </div>
                {product.generic_name ? (
                  <p className="text-sm text-muted-foreground">{product.generic_name}</p>
                ) : null}
                {product.strength_label ? (
                  <p className="text-xs text-muted-foreground mt-1">{product.strength_label}</p>
                ) : null}
              </div>

              <label className="flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 cursor-pointer">
                <Stethoscope className="w-4 h-4 text-primary shrink-0" aria-hidden />
                <span className="text-sm font-medium">Detailing view</span>
                <Switch checked={detailingView} onCheckedChange={setDetailingView} aria-label="Toggle detailing view" />
              </label>
            </div>

            {detailingView ? (
              <ProductTalkingPointsPanel
                points={points}
                regulatoryStatus={product.regulatory_status}
              />
            ) : (
              <section className="rounded-xl border border-border bg-card p-4 space-y-3">
                <h2 className="text-sm font-semibold">Commercial reference</h2>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground text-xs">Target retail</dt>
                    <dd className="font-medium">{formatLtrReferenceUsd(product.target_retail_price)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-xs">Min wholesale</dt>
                    <dd className="font-medium">{formatLtrReferenceUsd(product.min_wholesale_price)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-xs">Seeding category</dt>
                    <dd>
                      {product.seeding_category
                        ? SEEDING_CATEGORY_LABELS[product.seeding_category as SeedingProductCategory]
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground text-xs">Regulatory</dt>
                    <dd className="mt-0.5">
                      <RegulatoryStatusBadge status={product.regulatory_status} />
                    </dd>
                  </div>
                </dl>
              </section>
            )}

            {canManage ? (
              <section className="rounded-xl border border-dashed border-border bg-muted/20 p-4 space-y-4">
                <h2 className="text-sm font-semibold">Feature / benefit template (admin)</h2>
                <p className="text-xs text-muted-foreground">
                  Snr PM structure — three talking points for Med Rep detailing.
                </p>
                {([1, 2, 3] as const).map((n) => (
                  <div key={n} className="grid gap-2 sm:grid-cols-2 border-t border-border/60 pt-3 first:border-0 first:pt-0">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Feature {n}</Label>
                      <Input
                        value={(draft[`feature_${n}` as keyof ProductDetail] as string | null) ?? ''}
                        onChange={(e) => patchField(`feature_${n}` as keyof ProductDetail, e.target.value)}
                        placeholder="Product capability headline"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label>Benefit {n}</Label>
                      <Input
                        value={(draft[`benefit_${n}` as keyof ProductDetail] as string | null) ?? ''}
                        onChange={(e) => patchField(`benefit_${n}` as keyof ProductDetail, e.target.value)}
                        placeholder="Clinical value for the HCP"
                      />
                    </div>
                  </div>
                ))}
                <Button
                  type="button"
                  onClick={() => saveDetailing.mutate(draft)}
                  disabled={saveDetailing.isPending}
                >
                  {saveDetailing.isPending ? 'Saving…' : 'Save detailing copy'}
                </Button>
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </HifeCrmGate>
  )
}
