import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  CheckCircle2,
  ClipboardCopy,
  FileText,
  FolderTree,
  Gavel,
  Package,
  ShieldAlert,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import Modal from '@/components/ui/Modal'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { loadRegulatorySubmissionsCsv } from '@/lib/loadRegulatorySubmissionsCsv'
import { enrichPipelineRow, pipelineSummary } from '@/lib/regulatoryPipelineLogic'
import type { PipelineRowView } from '@/lib/regulatoryPipelineTypes'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { draftDfcaInquiryLetter } from './draftDfcaInquiryLetter'
import { buildImportForm2013Pdf } from './buildImportForm2013Pdf'

type ShipmentOption = {
  id: string
  shipment_reference: string
  supplier_name: string | null
  batch_count: number
}

export default function RegulatoryPipelinePage() {
  const [letterProduct, setLetterProduct] = useState<PipelineRowView | null>(null)
  const [shipmentId, setShipmentId] = useState('')
  const [generatingPdf, setGeneratingPdf] = useState(false)

  const { data: products = [], isLoading, isError } = useQuery({
    queryKey: queryKeys.regulatory.pipeline(),
    queryFn: loadRegulatorySubmissionsCsv,
    staleTime: 60_000,
  })

  const rows = useMemo(() => products.map(enrichPipelineRow), [products])
  const summary = useMemo(() => pipelineSummary(rows), [rows])

  const { data: shipments = [] } = useQuery({
    queryKey: queryKeys.regulatory.verificationShipments(),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('list_landed_cost_shipments_for_verification')
      if (error) throw error
      return (data ?? []) as ShipmentOption[]
    },
  })

  async function handleGenerate2013Pdf() {
    if (!shipmentId) {
      toast.error('Select a landed cost shipment')
      return
    }
    setGeneratingPdf(true)
    try {
      const { data, error } = await wholesaleDb.rpc('get_import_form_lines_for_shipment', {
        p_shipment_id: shipmentId,
      })
      if (error) throw error
      const payload = data as {
        shipment_reference: string
        supplier_name: string | null
        arrival_port: string | null
        applicant_name: string
        applicant_address: string
        lines: Array<{
          line_no: number
          generic_name: string
          strength: string
          brand_name: string
          batch_no: string
          expiry_date: string | null
          country_of_origin: string
          quantity: number
          manufacturer: string
        }>
      }
      if (!payload.lines?.length) {
        toast.error('No batches on this shipment — link batches in landed cost first')
        return
      }
      await buildImportForm2013Pdf({
        shipmentReference: payload.shipment_reference,
        supplierName: payload.supplier_name,
        arrivalPort: payload.arrival_port,
        applicantName: payload.applicant_name,
        applicantAddress: payload.applicant_address,
        lines: payload.lines,
      })
      toast.success('2013 import form PDF generated (inventory_items names)')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'PDF failed')
    } finally {
      setGeneratingPdf(false)
    }
  }

  async function copyInquiryLetter() {
    if (!letterProduct) return
    await navigator.clipboard.writeText(draftDfcaInquiryLetter(letterProduct))
    toast.success('DFCA inquiry letter copied')
  }

  return (
    <div className="max-w-[1400px] mx-auto space-y-4 p-1">
      <header className={cn(erpCardCls, 'p-5 border-l-4 border-l-[#1e3a5f]')}>
        <div className="flex flex-wrap justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold flex items-center gap-2 text-[#1e3a5f]">
              <Gavel className="w-5 h-5" />
              18-Month Silence Dashboard
            </h1>
            <p className="text-sm text-[#6B7280] mt-1">
              Regulatory Control Center — loaded from{' '}
              <code className="text-xs">regulatory_submissions_summary.csv</code>. Artepharm &amp; APDL
              products pending &gt;12 months are highlighted in red. DFCA inquiry letters pull submission
              dates and dossier context from this file.
            </p>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/regulatory/ctd-vault">
              <FolderTree className="w-4 h-4 mr-1" />
              CTD vault
            </Link>
          </Button>
        </div>
      </header>

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Products', value: summary.total, icon: Package },
          {
            label: 'Critical delay (Artepharm / APDL)',
            value: summary.critical,
            icon: ShieldAlert,
            alert: true,
          },
          { label: 'Over 12 months (red)', value: summary.overTwelveMonths, icon: ShieldAlert, alert: true },
          { label: 'Approved', value: summary.approved, icon: FileText },
          { label: 'Annex II missing', value: summary.annexIiMissing, icon: ShieldAlert },
        ].map((card) => (
          <div
            key={card.label}
            className={cn(
              erpCardCls,
              'p-4',
              card.alert && Number(card.value) > 0 && 'border-red-700 bg-red-950/10',
            )}
          >
            <p className={erpMetricLabelCls}>{card.label}</p>
            <p className="text-2xl font-semibold mt-1 flex items-center gap-2">
              <card.icon className={cn('w-5 h-5', card.alert ? 'text-red-800' : 'text-[#1e3a5f]')} />
              {card.value}
            </p>
          </div>
        ))}
      </div>

      <section className={cn(erpCardCls, 'p-4 overflow-x-auto')}>
        <h2 className="text-sm font-semibold mb-3">Submission pipeline</h2>
        {isLoading ? (
          <p className="text-sm text-[#6B7280] py-8 text-center">Loading CSV…</p>
        ) : isError ? (
          <p className="text-sm text-red-600 py-8 text-center">Failed to load regulatory_submissions_summary.csv</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Generic</TableHead>
                <TableHead>Manufacturer</TableHead>
                <TableHead>Submitted</TableHead>
                <TableHead className="text-center">Days</TableHead>
                <TableHead className="text-center">Annex II</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn(
                    row.isOverTwelveMonths &&
                      'bg-red-950 text-red-50 hover:bg-red-900 [&_td]:border-red-900',
                    row.isCriticalDelay &&
                      !row.isOverTwelveMonths &&
                      'bg-amber-50 border-l-4 border-l-amber-600',
                  )}
                >
                  <TableCell className="font-medium">
                    {row.brandName}
                    {row.delayLabel ? (
                      <span className="block text-[10px] font-bold uppercase tracking-wide text-red-200">
                        {row.delayLabel}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs max-w-[180px]">{row.genericName}</TableCell>
                  <TableCell className="text-xs max-w-[160px]">{row.manufacturer}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{row.submissionDateDisplay}</TableCell>
                  <TableCell className="text-center tabular-nums font-semibold">
                    {row.daysSinceSubmission}
                  </TableCell>
                  <TableCell className="text-center">
                    {row.annexIiRaw?.toLowerCase() === 'yes' ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto" aria-label="Annex II present" />
                    ) : (
                      <span className="text-xs text-amber-600">No</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs">{row.approvalStatus}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant={row.isOverTwelveMonths || row.isCriticalDelay ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => setLetterProduct(row)}
                    >
                      Generate DFCA inquiry letter
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>

      <section className={cn(erpCardCls, 'p-4 space-y-3')}>
        <h2 className="text-sm font-semibold">2013 import form generator</h2>
        <p className="text-xs text-[#6B7280]">
          Particulars of Applicant + Authentication of Drugs PDF. Generic name and strength are pulled
          from <code className="text-xs">inventory_items</code> (not free-typed).
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-[240px]">
            <label className="text-xs font-medium block mb-1">Shipment ID (landed cost)</label>
            <select
              className="w-full rounded-md border border-[#E0E3E6] px-3 py-2 text-sm"
              value={shipmentId}
              onChange={(e) => setShipmentId(e.target.value)}
            >
              <option value="">Select shipment…</option>
              {shipments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shipment_reference}
                  {s.supplier_name ? ` · ${s.supplier_name}` : ''} ({s.batch_count} batches)
                </option>
              ))}
            </select>
          </div>
          <Button type="button" disabled={generatingPdf || !shipmentId} onClick={() => void handleGenerate2013Pdf()}>
            {generatingPdf ? 'Generating…' : 'Generate 2013 import PDF'}
          </Button>
        </div>
      </section>

      {letterProduct ? (
        <Modal
          title={`DFCA inquiry — ${letterProduct.brandName}`}
          onClose={() => setLetterProduct(null)}
          wide
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => setLetterProduct(null)}>
                Close
              </Button>
              <Button type="button" onClick={() => void copyInquiryLetter()}>
                <ClipboardCopy className="w-4 h-4" />
                Copy letter
              </Button>
            </>
          }
        >
          <pre className="text-xs whitespace-pre-wrap font-mono leading-relaxed bg-[#f8f9fa] p-4 rounded-md border max-h-[55vh] overflow-y-auto">
            {draftDfcaInquiryLetter(letterProduct)}
          </pre>
        </Modal>
      ) : null}
    </div>
  )
}
