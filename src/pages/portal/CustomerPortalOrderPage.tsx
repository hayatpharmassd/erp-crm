import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls } from '@/lib/erpTheme'
import { formatCurrency } from '@/lib/utils'

type CatalogItem = {
  sku_id: string
  brand_name: string
  unit_price: number
  available_lsu: number
}

type CartLine = {
  key: string
  sku_id: string
  brand_name: string
  quantity: number
  unit_price: number
}

const LOYALTY_POINTS_COST = 1000
const LOYALTY_DISCOUNT_PCT = 5

export default function CustomerPortalOrderPage() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [applyLoyalty, setApplyLoyalty] = useState(false)

  const { data: dashboard } = useQuery({
    queryKey: queryKeys.portal.dashboard(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_customer_portal_dashboard')
      if (error) throw error
      return row as { med_points: number; loyalty_level: string }
    },
  })

  const medPoints = Number(dashboard?.med_points ?? 0)
  const loyaltyEligible = medPoints >= LOYALTY_POINTS_COST

  const { data: catalog = [], isLoading } = useQuery({
    queryKey: queryKeys.portal.catalog(),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_customer_portal_catalog')
      if (error) throw error
      return (data ?? []) as CatalogItem[]
    },
  })

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return catalog.slice(0, 30)
    return catalog.filter((c) => c.brand_name.toLowerCase().includes(q)).slice(0, 30)
  }, [catalog, search])

  const subtotal = useMemo(
    () => cart.reduce((s, l) => s + l.quantity * l.unit_price, 0),
    [cart],
  )

  const total = useMemo(() => {
    if (applyLoyalty && loyaltyEligible) {
      return subtotal * (1 - LOYALTY_DISCOUNT_PCT / 100)
    }
    return subtotal
  }, [subtotal, applyLoyalty, loyaltyEligible])

  const submit = useMutation({
    mutationFn: async () => {
      const lines = cart.map((l) => ({
        sku_id: l.sku_id,
        brand_name: l.brand_name,
        quantity: l.quantity,
        sell_uom_code: 'LSU',
        unit_price: l.unit_price,
        line_total: l.quantity * l.unit_price,
      }))
      const { data, error } = await wholesaleDb.rpc('submit_b2b_requisition', {
        p_lines: lines,
        p_apply_loyalty_discount: applyLoyalty && loyaltyEligible,
      })
      if (error) throw error
      return data as { requisition_number: string; order_ref: string }
    },
    onSuccess: (res) => {
      toast.success(`Requisition ${res.requisition_number} queued for cashier (${res.order_ref})`)
      setCart([])
      void qc.invalidateQueries({ queryKey: queryKeys.portal.dashboard() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Submit failed'),
  })

  function addLine(item: CatalogItem) {
    setCart((c) => {
      const existing = c.find((x) => x.sku_id === item.sku_id)
      if (existing) {
        return c.map((x) => (x.sku_id === item.sku_id ? { ...x, quantity: x.quantity + 1 } : x))
      }
      return [
        ...c,
        {
          key: `${item.sku_id}-${Date.now()}`,
          sku_id: item.sku_id,
          brand_name: item.brand_name,
          quantity: 1,
          unit_price: item.unit_price,
        },
      ]
    })
  }

  return (
    <div className="space-y-4">
      <div className="text-white">
        <Link to="/portal" className="text-sm text-white/70 hover:text-white">
          ← Dashboard
        </Link>
        <h1 className="text-xl font-bold mt-1">Direct order / requisition</h1>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className={erpCardCls + ' p-4'}>
          <Input placeholder="Search catalog…" value={search} onChange={(e) => setSearch(e.target.value)} />
          {isLoading ? (
            <div className="py-8 flex justify-center">
              <Spinner />
            </div>
          ) : (
            <ul className="mt-3 divide-y max-h-96 overflow-y-auto">
              {filtered.map((item) => (
                <li key={item.sku_id} className="py-2 flex justify-between gap-2 text-sm">
                  <div>
                    <p className="font-medium">{item.brand_name}</p>
                    <p className="text-xs text-[#6B7280]">
                      {formatCurrency(item.unit_price, 'USD')} · {item.available_lsu} LSU avail.
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => addLine(item)}>
                    <Plus className="w-3 h-3" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={erpCardCls + ' p-4'}>
          <div className="flex items-center justify-between gap-2 mb-3 rounded-lg bg-[#F7F9FB] px-3 py-2">
            <div>
              <p className="text-xs text-[#6B7280] uppercase tracking-widest">Med-Points balance</p>
              <p className="text-lg font-bold text-[#31C48D]">{medPoints.toLocaleString()}</p>
            </div>
            {loyaltyEligible ? (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyLoyalty}
                  onChange={(e) => setApplyLoyalty(e.target.checked)}
                  className="rounded border-[#31C48D]"
                />
                Apply loyalty discount ({LOYALTY_DISCOUNT_PCT}% · {LOYALTY_POINTS_COST.toLocaleString()} pts)
              </label>
            ) : (
              <p className="text-xs text-[#6B7280] max-w-[10rem] text-right">
                Earn {LOYALTY_POINTS_COST.toLocaleString()} Med-Points to unlock loyalty discount
              </p>
            )}
          </div>
          <p className="font-semibold mb-2">Requisition cart</p>
          {cart.length === 0 ? (
            <p className="text-sm text-[#6B7280]">Add products from the catalog.</p>
          ) : (
            <ul className="space-y-2">
              {cart.map((line) => (
                <li key={line.key} className="flex items-center gap-2 text-sm">
                  <div className="flex-1 min-w-0">
                    <p className="truncate font-medium">{line.brand_name}</p>
                    <Input
                      type="number"
                      min={1}
                      className="h-8 mt-1 w-20"
                      value={line.quantity}
                      onChange={(e) =>
                        setCart((c) =>
                          c.map((x) =>
                            x.key === line.key ? { ...x, quantity: Number(e.target.value) || 1 } : x,
                          ),
                        )
                      }
                    />
                  </div>
                  <span className="tabular-nums">{formatCurrency(line.quantity * line.unit_price, 'USD')}</span>
                  <button type="button" onClick={() => setCart((c) => c.filter((x) => x.key !== line.key))}>
                    <Trash2 className="w-4 h-4 text-[#F06292]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {applyLoyalty && loyaltyEligible && subtotal > total ? (
            <p className="text-sm text-[#6B7280] mt-4 line-through">{formatCurrency(subtotal, 'USD')}</p>
          ) : null}
          <p className="text-lg font-bold mt-1">Total {formatCurrency(total, 'USD')}</p>
          <Button
            className="w-full mt-3"
            disabled={!cart.length || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? 'Submitting…' : 'Submit pending order to cashier'}
          </Button>
        </div>
      </div>
    </div>
  )
}
