import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { FileDown, Shield } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls } from '@/lib/erpTheme'
import { formatCurrency } from '@/lib/utils'
import type { VerificationLine } from '@/lib/regulatoryTypes'
import { buildVerificationImportPdf } from './buildVerificationImportPdf'

type ShipmentOption = {
  id: string
  shipment_reference: string
  supplier_name: string | null
  verification_status: string
  batch_count: number
}

type VerificationPayload = {
  shipment_id: string
  shipment_reference: string
  supplier_name: string | null
  arrival_port: string | null
  freight_total: number
  customs_total: number
  clearing_fees: number
  lines: VerificationLine[]
}

export default function RegulatoryVerificationPage() {
  const [selectedId, setSelectedId] = useState<string>('')
  const [generating, setGenerating] = useState(false)

  const { data: shipments = [], isLoading: listLoading } = useQuery({
    queryKey: queryKeys.regulatory.verificationShipments(),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('list_landed_cost_shipments_for_verification')
      if (error) throw error
      return (data ?? []) as ShipmentOption[]
    },
  })

  const { data: verification, isLoading: linesLoading } = useQuery({
    queryKey: queryKeys.regulatory.verificationLines(selectedId),
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const { data, error } = await wholesaleDb.rpc('get_verification_import_lines', {
        p_shipment_id: selectedId,
      })
      if (error) throw error
      return data as VerificationPayload
    },
  })

  async function handleGeneratePdf() {
    if (!verification?.lines?.length) {
      toast.error('No lines to export for this shipment')
      return
    }
    setGenerating(true)
    try {
      await buildVerificationImportPdf({
        shipmentReference: verification.shipment_reference,
        supplierName: verification.supplier_name,
        arrivalPort: verification.arrival_port,
        lines: verification.lines,
      })
      toast.success('DFCA verification PDF generated')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'PDF failed')
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-4 p-1">
      <header className={erpCardCls + ' p-5'}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#31C48D]" />
          Verification generator
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Maps landed-cost shipment batches into the DFCA &quot;Application for Verification of Pharmaceutical
          Imports&quot; (Reviewed January 2013).
        </p>
      </header>

      <div className={erpCardCls + ' p-4 space-y-3'}>
        <label className="text-sm font-medium">Landed cost shipment</label>
        {listLoading ? (
          <Spinner size="sm" />
        ) : (
          <select
            className="w-full rounded-md border border-[#E0E3E6] px-3 py-2 text-sm"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">Select shipment…</option>
            {shipments.map((s) => (
              <option key={s.id} value={s.id}>
                {s.shipment_reference}
                {s.supplier_name ? ` · ${s.supplier_name}` : ''} ({s.batch_count} batches)
              </option>
            ))}
          </select>
        )}
        {verification ? (
          <p className="text-xs text-[#6B7280]">
            Pool: {formatCurrency(verification.freight_total + verification.customs_total + verification.clearing_fees, 'USD')}{' '}
            landed cost · {verification.lines.length} line(s)
          </p>
        ) : null}
      </div>

      {selectedId && linesLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : verification?.lines?.length ? (
        <>
          <div className="flex justify-end">
            <Button onClick={() => void handleGeneratePdf()} disabled={generating}>
              <FileDown className="w-4 h-4 mr-1" />
              {generating ? 'Building PDF…' : 'Generate print-ready PDF'}
            </Button>
          </div>
          <div className={erpCardCls + ' overflow-x-auto'}>
            <table className="w-full text-sm">
              <thead className="bg-[#F7F9FB] border-b border-[#E0E3E6]">
                <tr>
                  <th className="px-3 py-2 text-left">S/No</th>
                  <th className="px-3 py-2 text-left">Generic</th>
                  <th className="px-3 py-2 text-left">Brand</th>
                  <th className="px-3 py-2 text-left">Strength</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-left">Batch</th>
                  <th className="px-3 py-2 text-left">Expiry</th>
                  <th className="px-3 py-2 text-left">Origin</th>
                  <th className="px-3 py-2 text-left">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E3E6]">
                {verification.lines.map((line) => (
                  <tr key={`${line.stock_batch_id}-${line.line_no}`}>
                    <td className="px-3 py-2">{line.line_no}</td>
                    <td className="px-3 py-2">{line.generic_name}</td>
                    <td className="px-3 py-2 font-medium">{line.brand_name}</td>
                    <td className="px-3 py-2">{line.strength}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{line.quantity}</td>
                    <td className="px-3 py-2 font-mono text-xs">{line.batch_no}</td>
                    <td className="px-3 py-2">{line.expiry_date?.slice(0, 10) ?? '—'}</td>
                    <td className="px-3 py-2">{line.country_of_origin}</td>
                    <td className="px-3 py-2">
                      <RegulatoryStatusBadge status={line.regulatory_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : selectedId ? (
        <p className="text-sm text-[#6B7280] text-center py-8">No batches linked to this shipment yet.</p>
      ) : null}
    </div>
  )
}
