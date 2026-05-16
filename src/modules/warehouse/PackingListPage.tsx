import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Package, Snowflake, MapPin, Link2, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { supabase } from '@/lib/supabase'
import { erpCardCls } from '@/lib/erpTheme'
import { cn, formatDate } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { canManagePackingAndStockTake } from '@/modules/wholesale/roleCapabilities'
import WarehouseQtyDisplay from './WarehouseQtyDisplay'

type TaxInvoiceRow = {
  id: string
  document_number: string
  status: string
  customer_id: string
  invoice_id: string | null
  total_amount: number
  created_at: string
  customers: { name: string } | null
}

type PickLine = {
  id: string
  line_no: number
  sku_id: string
  quantity_lsu: number
  pick_bin_code: string | null
  pick_carton_label: string | null
  fefo_rank: number | null
  products: {
    brand_name: string
    storage_condition: string | null
  } | null
  stock_batches: {
    batch_number: string
    expiry_date: string | null
    requires_cold_chain: boolean
  } | null
}

const STORAGE_SORT: Record<string, number> = {
  ambient: 1,
  controlled: 2,
  cold_chain: 3,
}

export default function PackingListPage() {
  const { effectiveRole } = useAuth()
  const qc = useQueryClient()
  const canPack = canManagePackingAndStockTake(effectiveRole)

  const [selectedTaxId, setSelectedTaxId] = useState<string | null>(null)
  const [selectedPackId, setSelectedPackId] = useState<string | null>(null)
  const [packNumber, setPackNumber] = useState('')

  const { data: taxInvoices = [], isLoading: taxLoading } = useQuery({
    queryKey: ['packing_ready_tax_invoices'],
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('sales_documents')
        .select(
          'id, document_number, status, customer_id, invoice_id, total_amount, created_at, customers(name)',
        )
        .eq('document_type', 'tax_invoice')
        .neq('status', 'cancelled')
        .neq('status', 'void')
        .order('created_at', { ascending: false })
        .limit(60)
      if (error) throw error
      const rows = (data ?? []) as unknown as TaxInvoiceRow[]
      const { data: packingKids } = await wholesaleDb
        .from('sales_documents')
        .select('parent_document_id')
        .eq('document_type', 'packing_list')
        .not('parent_document_id', 'is', null)
      const hasPack = new Set((packingKids ?? []).map((r: { parent_document_id: string }) => r.parent_document_id))
      return rows.filter((r) => r.invoice_id && !hasPack.has(r.id))
    },
  })

  const selectedTax = taxInvoices.find((t) => t.id === selectedTaxId) ?? null

  const { data: packingLists = [] } = useQuery({
    queryKey: ['packing_lists_for_tax', selectedTaxId],
    enabled: !!selectedTaxId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('sales_documents')
        .select('id, document_number, status, created_at')
        .eq('document_type', 'packing_list')
        .eq('parent_document_id', selectedTaxId!)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data ?? []
    },
  })

  const activePackId = selectedPackId ?? (packingLists[0] as { id: string } | undefined)?.id ?? null

  const { data: pickLines = [], isLoading: linesLoading } = useQuery({
    queryKey: ['packing_pick_lines', activePackId],
    enabled: !!activePackId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('sales_document_lines')
        .select(
          `id, line_no, sku_id, quantity_lsu, pick_bin_code, pick_carton_label, fefo_rank,
           products(brand_name, storage_condition),
           stock_batches(batch_number, expiry_date, requires_cold_chain)`,
        )
        .eq('document_id', activePackId!)
        .order('fefo_rank', { ascending: true, nullsFirst: false })
      if (error) throw error
      const rows = (data ?? []) as unknown as PickLine[]
      return [...rows].sort((a, b) => {
        const sa = STORAGE_SORT[a.products?.storage_condition ?? 'ambient'] ?? 9
        const sb = STORAGE_SORT[b.products?.storage_condition ?? 'ambient'] ?? 9
        if (sa !== sb) return sa - sb
        const ea = a.stock_batches?.expiry_date ?? a.products?.storage_condition ?? ''
        const eb = b.stock_batches?.expiry_date ?? b.products?.storage_condition ?? ''
        return String(ea).localeCompare(String(eb))
      })
    },
  })

  const createPackingList = useMutation({
    mutationFn: async (taxId: string) => {
      const num = packNumber.trim() || `${selectedTax?.document_number ?? 'TAX'}-PL`
      const { data, error } = await wholesaleDb.rpc('chain_sales_document', {
        p_parent_id: taxId,
        p_child_type: 'packing_list',
        p_child_number: num,
      })
      if (error) throw error
      return (data ?? {}) as { child_id?: string }
    },
    onSuccess: (result) => {
      toast.success('Packing list created')
      qc.invalidateQueries({ queryKey: ['packing_ready_tax_invoices'] })
      qc.invalidateQueries({ queryKey: ['packing_lists_for_tax', selectedTaxId] })
      if (result.child_id) setSelectedPackId(result.child_id)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed'),
  })

  const fefoPick = useMutation({
    mutationFn: async (packId: string) => {
      const { error } = await supabase.rpc('generate_fefo_packing_lines', { p_document_id: packId })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('FEFO pick lines generated — bin & batch assigned')
      qc.invalidateQueries({ queryKey: ['packing_pick_lines', activePackId] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'FEFO pick failed'),
  })

  if (!canPack) {
    return (
      <div className={cn(erpCardCls, 'p-8 max-w-lg mx-auto text-center text-sm text-[#6B7280]')}>
        Packing & picking is available to store managers and warehouse admins.
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto text-[#1F2937]">
      <header className={cn(erpCardCls, 'p-6')}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Package className="w-5 h-5 text-[#31C48D]" />
          Picking & packing
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Tax invoices ready for delivery → generate packing list → FEFO pick by bin, batch, and expiry. Cold-chain
          lines are listed last — pack into the cold-box last.
        </p>
      </header>

      <div className="grid lg:grid-cols-5 gap-4">
        <div className={cn(erpCardCls, 'lg:col-span-2 overflow-hidden')}>
          <p className="px-4 py-3 text-xs font-semibold uppercase tracking-widest text-[#6B7280] border-b border-[#E0E3E6]">
            Tax invoices ready
          </p>
          {taxLoading ? (
            <div className="p-8 flex justify-center">
              <Spinner size="md" />
            </div>
          ) : taxInvoices.length === 0 ? (
            <p className="p-6 text-sm text-[#6B7280] text-center">No tax invoices awaiting packing.</p>
          ) : (
            <div className="divide-y divide-[#E0E3E6] max-h-[28rem] overflow-y-auto">
              {taxInvoices.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setSelectedTaxId(doc.id)
                    setSelectedPackId(null)
                    setPackNumber(`${doc.document_number}-PL`)
                  }}
                  className={cn(
                    'w-full text-left px-4 py-3 hover:bg-[#F7F9FB] transition-colors',
                    selectedTaxId === doc.id && 'bg-[#31C48D]/10',
                  )}
                >
                  <p className="text-sm font-medium">{doc.document_number}</p>
                  <p className="text-xs text-[#6B7280]">
                    {doc.customers?.name ?? 'Customer'} · {formatDate(doc.created_at)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={cn(erpCardCls, 'lg:col-span-3 p-4 space-y-4')}>
          {!selectedTax ? (
            <p className="text-sm text-[#6B7280] text-center py-12">Select a tax invoice to start picking.</p>
          ) : (
            <>
              <div>
                <p className="font-medium">{selectedTax.document_number}</p>
                <p className="text-xs text-[#6B7280]">{selectedTax.customers?.name}</p>
              </div>

              {packingLists.length === 0 ? (
                <div className="rounded-lg border border-[#E0E3E6] bg-[#F7F9FB] p-4 space-y-3">
                  <p className="text-sm">Create a packing list for this tax invoice.</p>
                  <div>
                    <Label>Packing list #</Label>
                    <Input value={packNumber} onChange={(e) => setPackNumber(e.target.value)} className="mt-1" />
                  </div>
                  <Button
                    size="sm"
                    disabled={createPackingList.isPending}
                    onClick={() => createPackingList.mutate(selectedTax.id)}
                  >
                    <Link2 className="w-4 h-4 mr-1" />
                    Generate packing list
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 items-center">
                    <Label className="sr-only">Packing list</Label>
                    <select
                      className="rounded-md border border-[#E0E3E6] bg-white px-2 py-1.5 text-sm"
                      value={activePackId ?? ''}
                      onChange={(e) => setSelectedPackId(e.target.value)}
                    >
                      {packingLists.map((pl: { id: string; document_number: string }) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.document_number}
                        </option>
                      ))}
                    </select>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!activePackId || fefoPick.isPending}
                      onClick={() => activePackId && fefoPick.mutate(activePackId)}
                    >
                      Run FEFO pick
                    </Button>
                  </div>

                  {linesLoading ? (
                    <Spinner size="sm" />
                  ) : pickLines.length === 0 ? (
                    <p className="text-sm text-[#6B7280]">
                      No pick lines yet — run FEFO pick to assign bins and batches.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-[#E0E3E6]">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="bg-[#F7F9FB] text-left text-xs text-[#6B7280]">
                            <th className="px-3 py-2 font-medium">#</th>
                            <th className="px-3 py-2 font-medium">SKU</th>
                            <th className="px-3 py-2 font-medium">Qty</th>
                            <th className="px-3 py-2 font-medium">Bin</th>
                            <th className="px-3 py-2 font-medium">Batch / expiry</th>
                            <th className="px-3 py-2 font-medium">Route</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pickLines.map((line) => {
                            const cold =
                              line.products?.storage_condition === 'cold_chain' ||
                              line.stock_batches?.requires_cold_chain
                            return (
                              <tr
                                key={line.id}
                                className={cn(
                                  'border-t border-[#E0E3E6]',
                                  cold && 'bg-sky-50/80',
                                )}
                              >
                                <td className="px-3 py-2 tabular-nums">{line.fefo_rank ?? line.line_no}</td>
                                <td className="px-3 py-2 font-medium">
                                  {line.products?.brand_name ?? line.sku_id.slice(0, 8)}
                                  {cold ? (
                                    <span className="ml-2 inline-flex items-center gap-0.5 rounded-full bg-sky-100 text-sky-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                                      <Snowflake className="w-3 h-3" />
                                      Cold — pack last
                                    </span>
                                  ) : null}
                                </td>
                                <td className="px-3 py-2">
                                  <WarehouseQtyDisplay skuId={line.sku_id} quantityLsu={line.quantity_lsu} />
                                </td>
                                <td className="px-3 py-2">
                                  <span className="inline-flex items-center gap-1 text-[#1F2937]">
                                    <MapPin className="w-3.5 h-3.5 text-[#6B7280]" />
                                    {line.pick_bin_code ?? '—'}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-xs">
                                  <p className="font-mono">{line.pick_carton_label ?? line.stock_batches?.batch_number ?? '—'}</p>
                                  <p className="text-[#6B7280]">
                                    {line.stock_batches?.expiry_date
                                      ? formatDate(line.stock_batches.expiry_date)
                                      : '—'}
                                  </p>
                                </td>
                                <td className="px-3 py-2">
                                  <ChevronRight className="w-4 h-4 text-[#31C48D]" />
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
