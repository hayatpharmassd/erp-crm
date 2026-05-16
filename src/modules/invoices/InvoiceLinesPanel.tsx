import { useQuery } from '@tanstack/react-query'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { formatCurrency } from '@/lib/utils'
import InvoicePharmaLinesPanel from '@/modules/pharma/inventory/InvoicePharmaLinesPanel'
import { calcLineTotal } from './invoiceLineMath'

interface LineDisplay {
  id: string
  sku_id: string
  quantity: number
  unit_price: number
  sell_uom_code: string
  line_discount_percent: number
  line_discount_amount: number
  bonus_qty_lsu: number
  line_total: number
  products: { brand_name: string } | null
}

interface Props {
  invoiceId: string
  currency?: string
  pharmaMode?: boolean
}

export default function InvoiceLinesPanel({ invoiceId, currency = 'USD', pharmaMode }: Props) {
  const { data: lines = [], isLoading } = useQuery({
    queryKey: ['invoice_lines', invoiceId],
    queryFn: async (): Promise<LineDisplay[]> => {
      const { data, error } = await wholesaleDb
        .from('invoice_line_items')
        .select(
          'id, sku_id, quantity, unit_price, sell_uom_code, line_discount_percent, line_discount_amount, bonus_qty_lsu, line_total, products(brand_name)',
        )
        .eq('invoice_id', invoiceId)
        .order('created_at')
      if (error) throw error
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: String(r.id),
        sku_id: String(r.sku_id),
        quantity: Number(r.quantity),
        unit_price: Number(r.unit_price),
        sell_uom_code: String(r.sell_uom_code ?? 'LSU'),
        line_discount_percent: Number(r.line_discount_percent ?? 0),
        line_discount_amount: Number(r.line_discount_amount ?? 0),
        bonus_qty_lsu: Number(r.bonus_qty_lsu ?? 0),
        line_total: Number(r.line_total ?? calcLineTotal({
          quantity: Number(r.quantity),
          unit_price: Number(r.unit_price),
          line_discount_percent: Number(r.line_discount_percent ?? 0),
          line_discount_amount: Number(r.line_discount_amount ?? 0),
        })),
        products: r.products as LineDisplay['products'],
      }))
    },
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-4 border-t border-border mt-3">
        <Spinner size="sm" />
      </div>
    )
  }

  if (!lines.length) {
    return (
      <p className="text-xs text-muted-foreground border-t border-border pt-3 mt-3">
        No SKU line items on this invoice.
      </p>
    )
  }

  return (
    <>
      <div className="border-t border-border pt-3 mt-3 overflow-x-auto">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
          Invoice lines
        </p>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-muted-foreground text-xs">
              <th className="font-medium pb-1">SKU</th>
              <th className="font-medium text-right pb-1">Qty</th>
              <th className="font-medium text-right pb-1">Price</th>
              <th className="font-medium text-right pb-1">Disc %</th>
              <th className="font-medium text-right pb-1">Disc $</th>
              <th className="font-medium text-right pb-1">Bonus</th>
              <th className="font-medium text-right pb-1">Total</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-t border-border/60">
                <td className="py-1 pr-2">{line.products?.brand_name ?? line.sku_id.slice(0, 8)}</td>
                <td className="py-1 text-right font-mono tabular-nums">{line.quantity}</td>
                <td className="py-1 text-right font-mono tabular-nums">{line.unit_price.toFixed(2)}</td>
                <td className="py-1 text-right font-mono tabular-nums text-amber-700">
                  {line.line_discount_percent > 0 ? `${line.line_discount_percent}%` : '—'}
                </td>
                <td className="py-1 text-right font-mono tabular-nums text-amber-700">
                  {line.line_discount_amount > 0 ? formatCurrency(line.line_discount_amount, currency) : '—'}
                </td>
                <td className="py-1 text-right font-mono tabular-nums text-emerald-700">
                  {line.bonus_qty_lsu > 0 ? line.bonus_qty_lsu : '—'}
                </td>
                <td className="py-1 text-right font-mono tabular-nums font-medium">
                  {formatCurrency(line.line_total, currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pharmaMode ? <InvoicePharmaLinesPanel invoiceId={invoiceId} /> : null}
    </>
  )
}
