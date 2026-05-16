import { useState, useMemo } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { supabase } from '@/lib/supabase'
import { getErrorMessage } from '@/lib/utils'
import { useHifeCustomers } from './useHifeCustomers'
import { useLtrProducts } from './useLtrProducts'
import { useAuth } from '@/hooks/useAuth'
import type { Employee } from '../payroll/useEmployees'
import type { Product } from '../../types'

interface ClinicCommitmentFormProps {
  clinicCustomerId: string
  mrEmployee: Employee | null
  disabled?: boolean
  onInserted?: () => void
}

export default function ClinicCommitmentForm({
  clinicCustomerId,
  mrEmployee,
  disabled,
  onInserted,
}: ClinicCommitmentFormProps) {
  const { user } = useAuth()
  const { data: pharmacies = [] } = useHifeCustomers('pharmacy')
  const { data: ltrProducts = [], isLoading: productsLoading } = useLtrProducts()

  const [pharmacyId, setPharmacyId] = useState('')
  const [productId, setProductId] = useState('')
  const [qty, setQty] = useState('')
  const [pending, setPending] = useState(false)

  const productById = useMemo(() => new Map<string, Product>(ltrProducts.map((p) => [p.id, p])), [ltrProducts])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!mrEmployee) {
      toast.error('No employee record linked to your profile.')
      return
    }
    if (!pharmacyId) {
      toast.error('Select a pharmacy.')
      return
    }
    if (!productId) {
      toast.error('Select an exclusive LTR product from the registry.')
      return
    }
    const q = Number(qty)
    if (!Number.isFinite(q) || q <= 0) {
      toast.error('Enter a positive quantity.')
      return
    }

    const product = productById.get(productId)
    const displayName = product?.brand_name?.trim() || 'Product'

    setPending(true)
    try {
      const { data, error } = await supabase
        .from('crm_commitments')
        .insert({
          employee_id: mrEmployee.id,
          customer_id: pharmacyId,
          clinic_customer_id: clinicCustomerId,
          pharmacy_customer_id: pharmacyId,
          product_id: productId,
          product_name: displayName,
          quantity: q,
          target_bonus_amount: 0,
          created_by: user?.id ?? null,
          status: 'open',
        })
        .select('id')
        .single()

      if (error) throw error

      const cid = data?.id
      if (cid) {
        const { error: fnErr } = await supabase.functions.invoke('crm-commitment-push', {
          body: { commitment_id: cid },
        })
        if (fnErr) {
          toast.warning('Commitment saved; fulfillment push failed — retry from server logs.', {
            description: fnErr.message,
          })
        }
      }

      toast.success('Commitment logged. SR notified (if push is configured).')
      setProductId('')
      setQty('')
      setPharmacyId('')
      onInserted?.()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setPending(false)
    }
  }

  if (!mrEmployee) {
    return (
      <p className="text-sm text-muted-foreground">
        Link your login to a payroll <strong>employee</strong> record to log MR commitments.
      </p>
    )
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="commit-pharmacy">Pharmacy (fulfillment zone)</Label>
        <select
          id="commit-pharmacy"
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          value={pharmacyId}
          onChange={(e) => setPharmacyId(e.target.value)}
          disabled={disabled || pending}
          required
        >
          <option value="">Select pharmacy…</option>
          {pharmacies.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="commit-product-ltr">Exclusive LTR product</Label>
        <select
          id="commit-product-ltr"
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          value={productId}
          onChange={(e) => setProductId(e.target.value)}
          disabled={disabled || pending || productsLoading || ltrProducts.length === 0}
          required
        >
          <option value="">{productsLoading ? 'Loading registry…' : 'Select promoted brand…'}</option>
          {ltrProducts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.brand_name}
              {p.generic_name ? ` — ${p.generic_name}` : ''}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-muted-foreground">
          Only <strong>Exclusive LTR</strong> SKUs from the product registry appear here — not general wholesale inventory.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="commit-qty">Quantity</Label>
        <Input
          id="commit-qty"
          type="number"
          step="any"
          min={0}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          disabled={disabled || pending}
          required
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Blind fulfillment: the Sales Rep sees only the pharmacy name and quantity in the push notification (product is
        communicated as the registered <strong>brand</strong>).
      </p>
      <Button type="submit" disabled={disabled || pending || ltrProducts.length === 0}>
        {pending ? 'Saving…' : 'Log commitment'}
      </Button>
    </form>
  )
}
