import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { FileStack, Plus, ArrowRight, Package, FileOutput, Save, Link2 } from 'lucide-react'
import RegulatoryHardStopAlert from '@/components/ui/RegulatoryHardStopAlert'
import { isRegulatoryHardStop, regulatoryHardStopMessage } from '@/lib/regulatoryHardStop'
import { isCreditLimitHardStop, creditLimitHardStopMessage } from '@/lib/creditLimitHardStop'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { supabase } from '@/lib/supabase'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls } from '@/lib/erpTheme'
import { DOCUMENT_PIPELINE, type SalesDocumentType } from '@/types/wholesaleSchema'
import { queryKeys } from '@/lib/queryKeys'
import { cn, formatDate } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { canManagePackingAndStockTake } from '@/modules/wholesale/roleCapabilities'
import DocumentLinesEditor from './DocumentLinesEditor'
import DocumentQuoteFxPanel from './DocumentQuoteFxPanel'
import { fetchDocumentLines, saveDocumentLines } from './saveDocumentLines'
import type { DocumentLineDraft } from './documentLineTypes'

const TYPE_LABEL: Record<SalesDocumentType, string> = {
  quotation: 'Quotation',
  proforma: 'Pro-forma',
  tax_invoice: 'Tax Invoice',
  packing_list: 'Packing List',
  delivery_note: 'Delivery Note',
}

const CONVERTIBLE: SalesDocumentType[] = ['quotation', 'proforma', 'tax_invoice']

type DocRow = {
  id: string
  document_type: SalesDocumentType
  document_number: string
  status: string
  customer_id: string
  parent_document_id: string | null
  invoice_id: string | null
  total_amount: number
  created_at: string
  customers: { name: string } | null
}

export default function DocumentPipelinePage() {
  const { effectiveRole, user } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canPack = canManagePackingAndStockTake(effectiveRole)

  const [filterType, setFilterType] = useState<SalesDocumentType | 'all'>('all')
  const [showCreate, setShowCreate] = useState(false)
  const [newType, setNewType] = useState<SalesDocumentType>('quotation')
  const [newNumber, setNewNumber] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [lines, setLines] = useState<DocumentLineDraft[]>([])
  const [linesLoaded, setLinesLoaded] = useState(false)
  const [convertInvoiceNum, setConvertInvoiceNum] = useState('')
  const [regulatoryStop, setRegulatoryStop] = useState<string | null>(null)
  const [creditStop, setCreditStop] = useState<string | null>(null)
  const [adminOverrideCode, setAdminOverrideCode] = useState('')
  const [chainNumber, setChainNumber] = useState('')

  const { data: customers = [] } = useQuery({
    queryKey: ['doc_pipeline_customers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('customers')
        .select('id, name')
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('name')
        .limit(200)
      if (error) throw error
      return data ?? []
    },
  })

  const { data: documents = [], isLoading } = useQuery({
    queryKey: ['sales_documents', filterType],
    queryFn: async () => {
      let q = wholesaleDb
        .from('sales_documents')
        .select(
          'id, document_type, document_number, status, customer_id, parent_document_id, invoice_id, total_amount, created_at, customers(name)',
        )
        .order('created_at', { ascending: false })
        .limit(80)
      if (filterType !== 'all') q = q.eq('document_type', filterType)
      const { data, error } = await q
      if (error) throw error
      return (data ?? []) as unknown as DocRow[]
    },
  })

  const selected = documents.find((d) => d.id === selectedId) ?? null

  useEffect(() => {
    if (!selectedId) {
      setLines([])
      setLinesLoaded(false)
      return
    }
    setLinesLoaded(false)
    fetchDocumentLines(selectedId)
      .then(setLines)
      .catch(() => setLines([]))
      .finally(() => setLinesLoaded(true))
  }, [selectedId])

  useEffect(() => {
    if (selected) {
      setConvertInvoiceNum(selected.document_number)
      setChainNumber(`${selected.document_number}-NEXT`)
      setRegulatoryStop(null)
      setCreditStop(null)
      setAdminOverrideCode('')
    }
  }, [selected?.id, selected?.document_number])

  const createDoc = useMutation({
    mutationFn: async () => {
      if (!customerId || !newNumber.trim()) throw new Error('Customer and document number required')
      const { error } = await wholesaleDb.from('sales_documents').insert({
        document_type: newType,
        document_number: newNumber.trim(),
        customer_id: customerId,
        created_by: user?.id ?? null,
        status: 'draft',
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Document created')
      setShowCreate(false)
      setNewNumber('')
      qc.invalidateQueries({ queryKey: ['sales_documents'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Create failed'),
  })

  const saveLines = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('No document selected')
      await saveDocumentLines(selectedId, lines)
      if (
        selected &&
        (selected.document_type === 'quotation' || selected.document_type === 'proforma')
      ) {
        const { error } = await wholesaleDb.rpc('refresh_sales_document_quote_fx', {
          p_document_id: selectedId,
        })
        if (error) throw error
      }
    },
    onSuccess: () => {
      toast.success('Lines saved')
      qc.invalidateQueries({ queryKey: ['sales_documents'] })
      if (selectedId) {
        void qc.invalidateQueries({ queryKey: queryKeys.finance.documentQuoteFx(selectedId) })
      }
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  })

  const convertToInvoice = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('No document selected')
      const { data, error } = await wholesaleDb.rpc('convert_sales_document_to_invoice', {
        p_document_id: selectedId,
        p_invoice_number: convertInvoiceNum.trim() || null,
        p_payment_terms: 'credit',
        p_admin_override_code: adminOverrideCode.trim() || null,
      })
      if (error) throw error
      return (data ?? {}) as { invoice_id?: string; invoice_number?: string }
    },
    onSuccess: (result) => {
      toast.success(`Invoice ${result?.invoice_number ?? ''} created`)
      qc.invalidateQueries({ queryKey: ['sales_documents'] })
      if (result?.invoice_id) navigate('/invoices')
    },
    onError: (e) => {
      if (isRegulatoryHardStop(e)) {
        setRegulatoryStop(regulatoryHardStopMessage(e))
        setCreditStop(null)
      } else if (isCreditLimitHardStop(e)) {
        setCreditStop(creditLimitHardStopMessage(e))
        setRegulatoryStop(null)
      } else {
        toast.error(e instanceof Error ? e.message : 'Conversion failed')
      }
    },
  })

  const chainDoc = useMutation({
    mutationFn: async ({
      parentId,
      childType,
    }: {
      parentId: string
      childType: SalesDocumentType
    }) => {
      const { data, error } = await wholesaleDb.rpc('chain_sales_document', {
        p_parent_id: parentId,
        p_child_type: childType,
        p_child_number: chainNumber.trim() || null,
      })
      if (error) throw error
      return (data ?? {}) as { child_id?: string; child_number?: string }
    },
    onSuccess: (result) => {
      toast.success(`Created ${result.child_number ?? 'child document'}`)
      qc.invalidateQueries({ queryKey: ['sales_documents'] })
      if (result.child_id) setSelectedId(result.child_id)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Chain failed'),
  })

  const fefoPick = useMutation({
    mutationFn: async (packingListId: string) => {
      const { data, error } = await supabase.rpc('generate_fefo_packing_lines', {
        p_document_id: packingListId,
      })
      if (error) throw error
      return data
    },
    onSuccess: () => {
      toast.success('FEFO pick lines generated')
      qc.invalidateQueries({ queryKey: ['sales_documents'] })
      if (selectedId) {
        fetchDocumentLines(selectedId).then(setLines).catch(() => undefined)
      }
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'FEFO pick failed'),
  })

  const canEditLines = selected && selected.status === 'draft' && !selected.invoice_id
  const canConvert =
    selected &&
    CONVERTIBLE.includes(selected.document_type) &&
    !selected.invoice_id &&
    selected.status !== 'converted'

  const chainTarget: { type: SalesDocumentType; label: string } | null =
    selected?.document_type === 'quotation'
      ? { type: 'proforma', label: 'Generate Pro-forma' }
      : selected?.document_type === 'proforma'
        ? { type: 'tax_invoice', label: 'Generate Tax Invoice' }
        : selected?.document_type === 'tax_invoice'
          ? { type: 'packing_list', label: 'Generate Packing List' }
          : null

  const canChain =
    chainTarget &&
    selected &&
    selected.status !== 'cancelled' &&
    selected.status !== 'void' &&
    !documents.some(
      (d) => d.parent_document_id === selected.id && d.document_type === chainTarget.type,
    )

  return (
    <div className="space-y-6 max-w-5xl mx-auto text-[#1F2937]">
      <header className={cn(erpCardCls, 'p-6')}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">Wholesale ERP</p>
            <h1 className="text-xl font-semibold mt-1 flex items-center gap-2">
              <FileStack className="w-5 h-5" />
              Document pipeline
            </h1>
            <p className="text-sm text-[#6B7280] mt-1 max-w-2xl">
              Quotation → Pro-forma → Tax Invoice → Packing List (FEFO) → Delivery Note. Convert quotations to
              invoices with line-level discounts.
            </p>
          </div>
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="w-4 h-4 mr-1" />
            New document
          </Button>
        </div>

        <div className="mt-6 flex flex-wrap gap-2 items-center">
          {DOCUMENT_PIPELINE.map((step, i) => (
            <div key={step.type} className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => setFilterType(step.type)}
                className={cn(
                  'rounded-md border px-2 py-1 transition-colors',
                  filterType === step.type
                    ? 'border-[#31C48D] bg-[#31C48D]/10 text-[#1F2937]'
                    : 'border-[#E0E3E6] bg-white text-[#6B7280] hover:bg-[#F7F9FB]',
                )}
              >
                {step.label}
              </button>
              {i < DOCUMENT_PIPELINE.length - 1 ? (
                <ArrowRight className="w-3 h-3 text-[#6B7280]" />
              ) : null}
            </div>
          ))}
          <button
            type="button"
            onClick={() => setFilterType('all')}
            className={cn(
              'rounded-md border px-2 py-1 text-xs ml-2',
              filterType === 'all' ? 'border-[#1F2937]' : 'border-[#E0E3E6]',
            )}
          >
            All
          </button>
        </div>
      </header>

      {showCreate ? (
        <div className={cn(erpCardCls, 'p-4 space-y-3')}>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <Label>Type</Label>
              <select
                className="mt-1 w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
                value={newType}
                onChange={(e) => setNewType(e.target.value as SalesDocumentType)}
              >
                {DOCUMENT_PIPELINE.map((s) => (
                  <option key={s.type} value={s.type}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>Document #</Label>
              <Input value={newNumber} onChange={(e) => setNewNumber(e.target.value)} className="mt-1" />
            </div>
            <div>
              <Label>Customer</Label>
              <select
                className="mt-1 w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                <option value="">Select…</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Button size="sm" disabled={createDoc.isPending} onClick={() => createDoc.mutate()}>
            {createDoc.isPending ? 'Creating…' : 'Create draft'}
          </Button>
        </div>
      ) : null}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className={cn(erpCardCls, 'overflow-hidden')}>
          {isLoading ? (
            <div className="p-10 flex justify-center">
              <Spinner size="md" />
            </div>
          ) : documents.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#6B7280]">
              No documents yet. Apply migration{' '}
              <code className="text-xs">20260630120000_wholesale_pharma_unified.sql</code> or create your first
              quotation.
            </p>
          ) : (
            <div className="divide-y divide-[#E0E3E6]">
              {documents.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedId(d.id)}
                  className={cn(
                    'w-full text-left flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#F7F9FB]',
                    selectedId === d.id && 'bg-[#31C48D]/10',
                  )}
                >
                  <div>
                    <p className="text-sm font-medium">
                      {TYPE_LABEL[d.document_type]} · {d.document_number}
                    </p>
                    <p className="text-xs text-[#6B7280]">
                      {d.customers?.name ?? 'Customer'} · {formatDate(d.created_at)} ·{' '}
                      <span className="capitalize">{d.status.replace(/_/g, ' ')}</span>
                      {d.invoice_id ? ' · invoiced' : ''}
                    </p>
                  </div>
                  <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                    {d.document_type === 'packing_list' && canPack ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={fefoPick.isPending}
                        onClick={() => fefoPick.mutate(d.id)}
                      >
                        <Package className="w-3.5 h-3.5 mr-1" />
                        FEFO
                      </Button>
                    ) : null}
                    {d.invoice_id ? (
                      <Button size="sm" variant="ghost" asChild>
                        <Link to="/invoices">Invoice</Link>
                      </Button>
                    ) : null}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={cn(erpCardCls, 'p-4 space-y-4')}>
          {!selected ? (
            <p className="text-sm text-[#6B7280] text-center py-8">Select a document to edit lines or convert.</p>
          ) : (
            <>
              <div>
                <p className="font-medium">
                  {TYPE_LABEL[selected.document_type]} · {selected.document_number}
                </p>
                <p className="text-xs text-[#6B7280] capitalize mt-0.5">
                  {selected.status.replace(/_/g, ' ')} · Total {selected.total_amount.toFixed(2)} USD
                </p>
              </div>

              {selected.document_type === 'quotation' || selected.document_type === 'proforma' ? (
                <DocumentQuoteFxPanel
                  documentId={selected.id}
                  documentType={selected.document_type}
                  totalUsd={selected.total_amount}
                />
              ) : null}

              {linesLoaded ? (
                <DocumentLinesEditor lines={lines} onChange={setLines} readOnly={!canEditLines} />
              ) : (
                <Spinner size="sm" />
              )}

              {regulatoryStop ? (
                <RegulatoryHardStopAlert message={regulatoryStop} onDismiss={() => setRegulatoryStop(null)} />
              ) : null}

              {creditStop ? (
                <div className="rounded-lg border border-[#E0E3E6] bg-white p-4 space-y-3 border-l-4 border-l-amber-400">
                  <p className="text-xs font-semibold uppercase tracking-widest text-amber-700">
                    Credit limit hard stop
                  </p>
                  <p className="text-sm text-[#1F2937]">{creditStop}</p>
                  <div>
                    <Label>Admin override code</Label>
                    <Input
                      value={adminOverrideCode}
                      onChange={(e) => setAdminOverrideCode(e.target.value)}
                      className="mt-1"
                      placeholder="WHOLESALE-OVERRIDE-2026"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={convertToInvoice.isPending || !adminOverrideCode.trim()}
                      onClick={() => convertToInvoice.mutate()}
                    >
                      Retry with override
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setCreditStop(null)}>
                      Dismiss
                    </Button>
                  </div>
                </div>
              ) : null}

              {canEditLines ? (
                <Button size="sm" variant="outline" disabled={saveLines.isPending} onClick={() => saveLines.mutate()}>
                  <Save className="w-4 h-4 mr-1" />
                  {saveLines.isPending ? 'Saving…' : 'Save lines'}
                </Button>
              ) : null}

              {canChain && chainTarget ? (
                <div className="border-t border-[#E0E3E6] pt-4 space-y-2">
                  <p className="text-xs font-semibold uppercase text-[#6B7280]">Document chain</p>
                  <div>
                    <Label>Child document #</Label>
                    <Input value={chainNumber} onChange={(e) => setChainNumber(e.target.value)} className="mt-1" />
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={chainDoc.isPending || !lines.some((l) => l.sku_id)}
                    onClick={() =>
                      chainDoc.mutate({ parentId: selected!.id, childType: chainTarget.type })
                    }
                  >
                    <Link2 className="w-4 h-4 mr-1" />
                    {chainDoc.isPending ? 'Generating…' : chainTarget.label}
                  </Button>
                  {chainTarget.type === 'packing_list' ? (
                    <p className="text-xs text-[#6B7280]">
                      Lines are sorted cold-chain → controlled → ambient for warehouse picking.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {canConvert ? (
                <div className="border-t border-[#E0E3E6] pt-4 space-y-2">
                  <p className="text-xs font-semibold uppercase text-[#6B7280]">Convert to invoice</p>
                  <div>
                    <Label>Invoice number</Label>
                    <Input
                      value={convertInvoiceNum}
                      onChange={(e) => setConvertInvoiceNum(e.target.value)}
                      className="mt-1"
                    />
                  </div>
                  <Button
                    size="sm"
                    disabled={convertToInvoice.isPending || !lines.some((l) => l.sku_id)}
                    onClick={() => convertToInvoice.mutate()}
                  >
                    <FileOutput className="w-4 h-4 mr-1" />
                    {convertToInvoice.isPending ? 'Converting…' : 'Create invoice'}
                  </Button>
                  {!lines.some((l) => l.sku_id) ? (
                    <p className="text-xs text-amber-700">Add at least one line before converting.</p>
                  ) : null}
                </div>
              ) : null}

              {selected.invoice_id ? (
                <Button size="sm" variant="outline" asChild>
                  <Link to="/invoices">View in Invoices</Link>
                </Button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
