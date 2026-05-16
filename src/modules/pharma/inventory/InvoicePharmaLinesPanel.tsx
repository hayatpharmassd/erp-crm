import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import Spinner from '@/components/ui/Spinner'
import BatchGenealogyModal from './BatchGenealogyModal'

interface LineRow {
  id: string
  quantity: number
  sell_uom_code: string | null
  sku_id: string
  products: { brand_name: string } | null
  allocations: Array<{ batch_id: string; quantity: number }>
}

interface Props {
  invoiceId: string
}

export default function InvoicePharmaLinesPanel({ invoiceId }: Props) {
  const [genealogyBatch, setGenealogyBatch] = useState<{ id: string; label: string } | null>(null)

  const { data: lines = [], isLoading } = useQuery({
    queryKey: ['invoice_pharma_lines', invoiceId],
    queryFn: async (): Promise<LineRow[]> => {
      const client = supabase as unknown as {
        from: (t: string) => {
          select: (q: string) => {
            eq: (col: string, val: string) => Promise<{ data: unknown[] | null; error: Error | null }>
          }
        }
      }
      const { data, error } = await client
        .from('invoice_line_items')
        .select(
          'id, quantity, sell_uom_code, sku_id, products(brand_name), invoice_stock_allocations(batch_id, quantity)',
        )
        .eq('invoice_id', invoiceId)
      if (error) throw error
      return (data ?? []).map((row) => {
        const r = row as Record<string, unknown>
        return {
          id: String(r.id),
          quantity: Number(r.quantity),
          sell_uom_code: (r.sell_uom_code as string | null) ?? null,
          sku_id: String(r.sku_id),
          products: r.products as LineRow['products'],
          allocations: (r.invoice_stock_allocations as LineRow['allocations']) ?? [],
        }
      })
    },
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-4">
        <Spinner size="sm" />
      </div>
    )
  }

  if (!lines.length) {
    return (
      <p className="text-xs text-neutral-600 border-t border-neutral-200 pt-3">
        No SKU lines on this invoice yet — add line items with LSU quantities to enable batch genealogy.
      </p>
    )
  }

  return (
    <>
      <div className="border-t border-neutral-200 pt-3 mt-3">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-2">Invoice lines (LSU)</p>
        <table className="w-full text-left pharma-dense-grid">
          <thead>
            <tr className="text-neutral-500">
              <th className="font-medium">SKU</th>
              <th className="font-medium text-right">Qty LSU</th>
              <th className="font-medium">UOM</th>
              <th className="font-medium text-right">Genealogy</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id} className="border-t border-neutral-100">
                <td className="py-1 pr-2">{line.products?.brand_name ?? line.sku_id.slice(0, 8)}</td>
                <td className="py-1 text-right tabular-nums">{line.quantity}</td>
                <td className="py-1 text-neutral-600">{line.sell_uom_code ?? '—'}</td>
                <td className="py-1 text-right">
                  {line.allocations.length ? (
                    line.allocations.map((a) => (
                      <Button
                        key={a.batch_id}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-[11px] text-primary"
                        onClick={() =>
                          setGenealogyBatch({
                            id: a.batch_id,
                            label: line.products?.brand_name ?? line.sku_id,
                          })
                        }
                      >
                        Batch
                      </Button>
                    ))
                  ) : (
                    <span className="text-[11px] text-neutral-400">No FEFO alloc</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {genealogyBatch ? (
        <BatchGenealogyModal
          batchId={genealogyBatch.id}
          label={genealogyBatch.label}
          onClose={() => setGenealogyBatch(null)}
        />
      ) : null}
    </>
  )
}
