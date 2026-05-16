import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Banknote, CreditCard, ParkingCircle, ScanLine, ShoppingCart, Trash2, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import DailyRateLockModal from '@/components/commercial/DailyRateLockModal'
import AdminOverrideModal from '@/components/commercial/AdminOverrideModal'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls, ERP_POSITIVE } from '@/lib/erpTheme'
import {
  cartDiscountExceedsGridlock,
  convertPosAmount,
  MAX_POS_DISCOUNT_PERCENT,
} from '@/lib/commercial/gridlock'
import { usePosCurrencyGuard } from '@/lib/commercial/usePosCurrencyGuard'
import { cn, formatCurrency } from '@/lib/utils'
import { useAllCustomers } from '@/modules/invoices/useCustomers'
import { useProductSkus } from '@/modules/invoices/useProductSkus'
import { useAuth } from '@/hooks/useAuth'
import { queryKeys } from '@/lib/queryKeys'

type PaymentMode = 'cash' | 'credit' | 'partial'

type CartLine = {
  key: string
  sku_id: string
  brand_name: string
  batch_id: string
  batch_number: string
  expiry_date: string | null
  quantity_lsu: number
  unit_price: number
  line_total: number
}

type FefoPeek = {
  ok: boolean
  error?: string
  batch_id?: string
  batch_number?: string
  expiry_date?: string | null
  suggested_unit_price?: number
}

type ParkedDraft = {
  park_ref: string
  customer_id: string | null
  customer_name: string | null
  payment_mode: string
  currency: string
  cart_discount_percent: number
  label: string | null
  parked_at: string
  line_count: number
}

function lineKey() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

export default function QuickInvoicePage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const gateMode = searchParams.get('gate') === '1'
  const qc = useQueryClient()
  const { user } = useAuth()
  const scanRef = useRef<HTMLInputElement>(null)

  const { data: guard, isLoading: guardLoading, refetch: refetchGuard } = usePosCurrencyGuard()
  const { data: customers = [] } = useAllCustomers()
  const { data: skus = [] } = useProductSkus()

  const [customerId, setCustomerId] = useState('')
  const [scan, setScan] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash')
  const [partialPaid, setPartialPaid] = useState('')
  const [currency, setCurrency] = useState<'USD' | 'SSP'>('USD')
  const [cartDiscountPercent, setCartDiscountPercent] = useState('')
  const [adding, setAdding] = useState(false)
  const [discountOverrideId, setDiscountOverrideId] = useState<string | null>(null)
  const [showDiscountOverride, setShowDiscountOverride] = useState(false)
  const [showParkedPicker, setShowParkedPicker] = useState(false)
  const [printManifest, setPrintManifest] = useState(false)
  const [printDeliveryNote, setPrintDeliveryNote] = useState(false)
  const [settlementType, setSettlementType] = useState<'cash' | 'bank_transfer'>('cash')

  const lockedRate = guard?.locked_rate ?? 0
  const salesBlocked = !guardLoading && guard != null && !guard.sales_allowed

  const discountPct = Math.max(0, Number(cartDiscountPercent) || 0)

  const cartSubtotal = useMemo(
    () => cart.reduce((s, l) => s + l.line_total, 0),
    [cart],
  )

  const cartTotal = useMemo(() => {
    const afterDiscount = cartSubtotal * (1 - discountPct / 100)
    return afterDiscount
  }, [cartSubtotal, discountPct])

  const displayTotal = useMemo(() => {
    if (currency === 'USD' || lockedRate <= 0) return cartTotal
    return convertPosAmount(cartTotal, 'USD', 'SSP', lockedRate)
  }, [cartTotal, currency, lockedRate])

  const { data: boostSkus = [] } = useQuery({
    queryKey: queryKeys.gamification.smartBoost(),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_pos_smart_boost_skus')
      if (error) throw error
      return (data ?? []) as Array<{ sku_id: string; brand_name: string; boost_reason: string }>
    },
    staleTime: 120_000,
  })

  const boostSkuIds = useMemo(() => new Set(boostSkus.map((b) => b.sku_id)), [boostSkus])

  const filteredSkus = useMemo(() => {
    const q = scan.trim().toLowerCase()
    if (!q) return []
    return skus.filter((s) => s.brand_name.toLowerCase().includes(q)).slice(0, 8)
  }, [scan, skus])

  const { data: parkedDrafts = [], refetch: refetchParked } = useQuery({
    queryKey: queryKeys.commercial.parkedSales(),
    queryFn: async (): Promise<ParkedDraft[]> => {
      const { data, error } = await wholesaleDb.rpc('list_parked_draft_sales')
      if (error) throw error
      return (data ?? []) as ParkedDraft[]
    },
  })

  const focusSearch = useCallback(() => {
    scanRef.current?.focus()
  }, [])

  async function addSkuToCart(skuId: string, brandName: string, qtyLsu = 1) {
    if (salesBlocked) {
      toast.error('POS locked — confirm daily rate first')
      return
    }
    setAdding(true)
    try {
      const { data, error } = await wholesaleDb.rpc('peek_fefo_batch_for_sku', {
        p_sku_id: skuId,
        p_quantity_lsu: qtyLsu,
      })
      if (error) throw error
      const peek = data as FefoPeek
      if (!peek?.ok) {
        toast.error(peek?.error ?? 'No FEFO batch available')
        return
      }
      let unitPrice = Number(peek.suggested_unit_price ?? 0)
      if (currency === 'SSP' && lockedRate > 0) {
        unitPrice = convertPosAmount(unitPrice, 'USD', 'SSP', lockedRate)
      }
      const lineTotal = unitPrice * qtyLsu
      setCart((prev) => [
        ...prev,
        {
          key: lineKey(),
          sku_id: skuId,
          brand_name: brandName,
          batch_id: peek.batch_id!,
          batch_number: peek.batch_number ?? '—',
          expiry_date: peek.expiry_date ?? null,
          quantity_lsu: qtyLsu,
          unit_price: unitPrice,
          line_total: lineTotal,
        },
      ])
      setScan('')
      scanRef.current?.focus()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not add line')
    } finally {
      setAdding(false)
    }
  }

  const submitMutation = useMutation({
    mutationFn: async (_overrideId: string | null) => {
      if (!customerId) throw new Error('Select a customer')
      if (!cart.length) throw new Error('Cart is empty')
      if (!lockedRate) throw new Error('Locked exchange rate missing')

      const lines = cart.map((l) => ({
        sku_id: l.sku_id,
        quantity: l.quantity_lsu,
        sell_uom_code: 'LSU',
        unit_price: l.unit_price,
        line_total: l.line_total,
      }))

      if (gateMode) {
        const { data, error } = await wholesaleDb.rpc('create_pos_gate_order', {
          p_customer_id: customerId,
          p_lines: lines,
          p_settlement_type: settlementType,
          p_currency: currency,
          p_print_manifest: printManifest,
          p_print_delivery_note: printDeliveryNote,
          p_locked_rate: lockedRate,
          p_cart_discount_percent: discountPct,
        })
        if (error) throw error
        return { gate: true as const, ...(data as Record<string, unknown>) }
      }

      const partialAmount = paymentMode === 'partial' ? Number(partialPaid) || 0 : 0
      const { data, error } = await wholesaleDb.rpc('create_quick_pos_sale', {
        p_customer_id: customerId,
        p_lines: lines,
        p_payment_mode: paymentMode,
        p_amount_paid: partialAmount,
        p_currency: currency,
        p_collected_by: user?.id ?? null,
        p_locked_rate: lockedRate,
        p_cart_discount_percent: discountPct,
      })
      if (error) throw error
      return { gate: false as const, ...(data as Record<string, unknown>) }
    },
    onSuccess: (res: { gate: boolean; order_ref?: string; invoice_number?: string; receipt_slug?: string }) => {
      qc.invalidateQueries({ queryKey: queryKeys.invoices.all() })
      qc.invalidateQueries({ queryKey: ['live_inventory'] })
      qc.invalidateQueries({ queryKey: queryKeys.pos.agentDashboard() })
      qc.invalidateQueries({ queryKey: queryKeys.pos.cashierCommand() })
      setCart([])
      setPartialPaid('')
      setCartDiscountPercent('')
      setDiscountOverrideId(null)
      if (res.gate) {
        toast.success('Order queued for cashier')
        const q = new URLSearchParams({
          ref: String(res.order_ref ?? ''),
          inv: String(res.invoice_number ?? ''),
          pm: printManifest ? '1' : '0',
          pd: printDeliveryNote ? '1' : '0',
        })
        navigate(`/pos/complete?${q.toString()}`)
        return
      }
      toast.success(`Sale posted — ${res.invoice_number}`)
      qc.invalidateQueries({ queryKey: queryKeys.custody.balance(user?.id ?? '') })
      navigate(`/sales/receipt/${res.receipt_slug}`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Sale failed'),
  })

  const tryCompleteSale = useCallback(() => {
    if (cartDiscountExceedsGridlock(discountPct) && !discountOverrideId) {
      setShowDiscountOverride(true)
      return
    }
    submitMutation.mutate(discountOverrideId)
  }, [discountPct, discountOverrideId, submitMutation])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault()
        focusSearch()
      }
      if (e.key === 'F9') {
        e.preventDefault()
        if (!salesBlocked && customerId && cart.length) {
          tryCompleteSale()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [salesBlocked, customerId, cart.length, focusSearch, tryCompleteSale])

  const parkMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await wholesaleDb.rpc('park_draft_sale', {
        p_customer_id: customerId || null,
        p_cart_json: cart,
        p_payment_mode: paymentMode,
        p_currency: currency,
        p_partial_paid: Number(partialPaid) || 0,
        p_cart_discount_percent: discountPct,
        p_label: customers.find((c) => c.id === customerId)?.name ?? null,
      })
      if (error) throw error
      return data as { park_ref: string }
    },
    onSuccess: (res) => {
      toast.success(`Cart parked (${res.park_ref})`)
      setCart([])
      setPartialPaid('')
      refetchParked()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Park failed'),
  })

  async function loadParked(parkRef: string) {
    const draft = parkedDrafts.find((d) => d.park_ref === parkRef)
    if (!draft) return
    const { data: rows, error } = await wholesaleDb
      .from('draft_sales')
      .select('cart_json, customer_id, payment_mode, currency, partial_paid, cart_discount_percent')
      .eq('park_ref', parkRef)
      .maybeSingle()
    if (error || !rows) {
      toast.error('Could not load parked sale')
      return
    }
    setCart((rows.cart_json as CartLine[]) ?? [])
    setCustomerId(rows.customer_id ?? '')
    setPaymentMode((rows.payment_mode as PaymentMode) ?? 'cash')
    setCurrency((rows.currency as 'USD' | 'SSP') ?? 'USD')
    setPartialPaid(String(rows.partial_paid ?? ''))
    setCartDiscountPercent(String(rows.cart_discount_percent ?? ''))
    setShowParkedPicker(false)
    await wholesaleDb.rpc('delete_parked_draft', { p_park_ref: parkRef })
    refetchParked()
    toast.success('Parked cart retrieved')
    focusSearch()
  }

  return (
    <>
      {guard && !guard.sales_allowed ? (
        <DailyRateLockModal guard={guard} onUnlocked={() => void refetchGuard()} />
      ) : null}

      {showDiscountOverride ? (
        <AdminOverrideModal
          action="discount_over_10"
          targetType="pos_cart"
          title="Discount gridlock override"
          description={`Cart discount exceeds ${MAX_POS_DISCOUNT_PERCENT}%. An admin must authorize before this sale can complete.`}
          onClose={() => setShowDiscountOverride(false)}
          onApproved={(id) => {
            setDiscountOverrideId(id)
            setShowDiscountOverride(false)
            submitMutation.mutate(id)
          }}
        />
      ) : null}

    <div
      className={cn('space-y-5', salesBlocked && 'pointer-events-none opacity-60')}
      style={{ background: '#F7F9FB', minHeight: '100%' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pointer-events-auto">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Commercial</p>
          <h1 className="text-xl font-semibold text-[#1F2937] flex items-center gap-2">
            <ShoppingCart className="w-5 h-5" style={{ color: ERP_POSITIVE }} />
            {gateMode ? 'Gate sale (cashier handoff)' : 'Fast-sale POS'}
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            {gateMode ? 'Payment at cashier — print releases after cash confirm. ' : ''}
            F2 search · F9 pay · locked rate{' '}
            {lockedRate > 0 ? (
              <span className="font-mono text-[#1F2937]">{lockedRate.toLocaleString()} SSP/USD</span>
            ) : (
              <span className="text-[#F06292]">pending</span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <Button
            variant="outline"
            size="sm"
            disabled={!cart.length || parkMutation.isPending}
            onClick={() => parkMutation.mutate()}
          >
            <ParkingCircle className="w-4 h-4 mr-1" />
            Park
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setShowParkedPicker((v) => !v)}
            disabled={parkedDrafts.length === 0}
          >
            Retrieve parked ({parkedDrafts.length})
          </Button>
          <Link
            to={gateMode ? '/pos/agent' : '/inventory/live'}
            className="text-sm text-[#31C48D] hover:underline self-center"
          >
            {gateMode ? '← Agent desk' : 'Live inventory →'}
          </Link>
        </div>
      </div>

      {showParkedPicker && parkedDrafts.length > 0 ? (
        <div className="rounded-lg border bg-white p-3 pointer-events-auto" style={{ borderColor: '#E0E3E6' }}>
          <p className="text-xs font-semibold text-[#6B7280] mb-2">Parked carts</p>
          <ul className="space-y-1">
            {parkedDrafts.map((d) => (
              <li key={d.park_ref}>
                <button
                  type="button"
                  className="w-full text-left text-sm px-2 py-1.5 rounded hover:bg-[#F7F9FB]"
                  onClick={() => void loadParked(d.park_ref)}
                >
                  <span className="font-mono text-[10px] text-[#6B7280]">{d.park_ref}</span>
                  {' — '}
                  {d.customer_name ?? 'No customer'} · {d.line_count} line(s)
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-5 pointer-events-auto">
        <div className="lg:col-span-3 space-y-4">
          <div className={erpCardCls + ' text-left'}>
            <Label className="text-xs">Customer</Label>
            <select
              className="mt-1 w-full rounded-md border border-[#E0E3E6] px-3 py-2 text-sm"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
            >
              <option value="">Select customer…</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>

          <div className={erpCardCls + ' text-left'}>
            <Label className="text-xs flex items-center gap-1">
              <ScanLine className="w-3.5 h-3.5" /> SKU scan / search <span className="text-[#9CA3AF]">(F2)</span>
            </Label>
            <Input
              ref={scanRef}
              autoFocus
              className="mt-2 font-mono"
              placeholder="Type or scan SKU name…"
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredSkus[0]) {
                  e.preventDefault()
                  void addSkuToCart(filteredSkus[0].id, filteredSkus[0].brand_name)
                }
              }}
            />
            {adding && <p className="text-xs text-[#6B7280] mt-2">Resolving FEFO batch…</p>}
            {filteredSkus.length > 0 && (
              <ul className="mt-2 border rounded-md divide-y max-h-40 overflow-y-auto">
                {filteredSkus.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      className="w-full text-left px-3 py-2 text-sm hover:bg-[#F7F9FB] flex items-center justify-between gap-2"
                      onClick={() => void addSkuToCart(s.id, s.brand_name)}
                    >
                      <span className="truncate">{s.brand_name}</span>
                      {boostSkuIds.has(s.id) ? (
                        <span
                          className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-semibold"
                          title="Smart boost — AI wants to move this SKU"
                        >
                          <Zap className="w-3 h-3" />
                          Boost
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border bg-white overflow-hidden" style={{ borderColor: '#E0E3E6' }}>
            <div className="px-4 py-2 border-b text-xs font-semibold uppercase tracking-wide text-[#6B7280] flex justify-between">
              <span>Cart ({cart.length})</span>
              {cartSubtotal !== cartTotal ? (
                <span className="line-through text-[#9CA3AF]">{formatCurrency(cartSubtotal, currency)}</span>
              ) : null}
            </div>
            {cart.length === 0 ? (
              <p className="text-sm text-[#6B7280] p-6 text-center">Add SKUs to start a sale.</p>
            ) : (
              <ul className="divide-y text-sm">
                {cart.map((line) => (
                  <li key={line.key} className="flex items-center gap-2 px-4 py-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate flex items-center gap-1">
                        {line.brand_name}
                        {boostSkuIds.has(line.sku_id) ? (
                          <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-label="Smart boost SKU" />
                        ) : null}
                      </p>
                      <p className="text-[10px] text-[#6B7280] font-mono">
                        Batch {line.batch_number} · {line.quantity_lsu} LSU
                      </p>
                    </div>
                    <span className="tabular-nums font-semibold">
                      {formatCurrency(line.line_total, currency)}
                    </span>
                    <button
                      type="button"
                      className="text-[#F06292] p-1"
                      onClick={() => setCart((c) => c.filter((x) => x.key !== line.key))}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className={erpCardCls + ' text-left space-y-3'}>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#6B7280]">
              {gateMode ? 'Settlement' : 'Payment'}
            </p>
            {gateMode ? (
              <>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setSettlementType('cash')} className={cn('flex-1 rounded-lg border px-2 py-2 text-xs font-medium', settlementType === 'cash' ? 'border-[#31C48D] bg-[#31C48D]/10' : 'border-[#E0E3E6]')}>Cash at cashier</button>
                  <button type="button" onClick={() => setSettlementType('bank_transfer')} className={cn('flex-1 rounded-lg border px-2 py-2 text-xs font-medium', settlementType === 'bank_transfer' ? 'border-amber-400 bg-amber-50' : 'border-[#E0E3E6]')}>Bank transfer</button>
                </div>
                <div className="space-y-2 rounded-lg border border-[#E0E3E6] p-3 text-sm">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={printManifest} onChange={(e) => { setPrintManifest(e.target.checked); if (!e.target.checked) setPrintDeliveryNote(false) }} />
                    Print manifest &amp; delivery note
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-[#6B7280]">
                    <input type="checkbox" checked={printDeliveryNote} onChange={(e) => setPrintDeliveryNote(e.target.checked)} disabled={!printManifest} />
                    Delivery note copy
                  </label>
                  <p className="text-[10px] text-[#9CA3AF]">Default off for in-person pickups</p>
                </div>
              </>
            ) : (
            <div className="flex gap-2">
              {(['cash', 'credit', 'partial'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMode(mode)}
                  className={cn(
                    'flex-1 rounded-lg border px-2 py-2 text-xs font-medium capitalize transition-colors',
                    paymentMode === mode
                      ? 'border-[#31C48D] bg-[#31C48D]/10 text-[#1F2937]'
                      : 'border-[#E0E3E6] text-[#6B7280]',
                  )}
                >
                  {mode === 'cash' && <Banknote className="w-4 h-4 mx-auto mb-1" />}
                  {mode === 'credit' && <CreditCard className="w-4 h-4 mx-auto mb-1" />}
                  {mode}
                </button>
              ))}
            </div>
            )}
            <select
              className="w-full rounded-md border border-[#E0E3E6] px-2 py-1.5 text-sm"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as 'USD' | 'SSP')}
            >
              <option value="USD">USD</option>
              <option value="SSP">SSP (at locked rate)</option>
            </select>
            <div>
              <Label className="text-xs">Cart discount % (max {MAX_POS_DISCOUNT_PERCENT}% without override)</Label>
              <Input
                type="number"
                min={0}
                max={100}
                step="0.5"
                className="mt-1"
                value={cartDiscountPercent}
                onChange={(e) => {
                  setCartDiscountPercent(e.target.value)
                  setDiscountOverrideId(null)
                }}
              />
            </div>
            {!gateMode && paymentMode === 'partial' && (
              <div>
                <Label className="text-xs">Amount collected now ({currency})</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  className="mt-1"
                  value={partialPaid}
                  onChange={(e) => setPartialPaid(e.target.value)}
                />
              </div>
            )}
            <div className="pt-2 border-t">
              <p className="text-[10px] uppercase text-[#6B7280]">Total</p>
              <p className="text-2xl font-semibold tabular-nums">{formatCurrency(displayTotal, currency)}</p>
              {currency === 'SSP' && lockedRate > 0 ? (
                <p className="text-[10px] text-[#6B7280]">
                  ≈ {formatCurrency(cartTotal, 'USD')} USD @ {lockedRate.toLocaleString()}
                </p>
              ) : null}
              {gateMode ? (
                <p className="text-[10px] text-[#F06292] mt-1">Queued for cashier — print after cash confirm</p>
              ) : null}
              {!gateMode && paymentMode === 'cash' && cartTotal > 0 ? (
                <p className="text-[10px] text-[#31C48D] mt-1">Records payment + custody immediately</p>
              ) : null}
            </div>
            <Button
              className="w-full bg-[#31C48D] hover:bg-[#2aa87a] text-white"
              disabled={!customerId || !cart.length || submitMutation.isPending || salesBlocked}
              onClick={() => tryCompleteSale()}
            >
              {submitMutation.isPending ? <Spinner size="sm" /> : gateMode ? 'Send to cashier (F9)' : 'Complete sale (F9)'}
            </Button>
          </div>
        </div>
      </div>
    </div>
    </>
  )
}
