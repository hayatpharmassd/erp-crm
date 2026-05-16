import { useEffect, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { formatCurrency, formatDate } from '@/lib/utils'

type ReceiptLine = {
  brand_name: string | null
  quantity: number
  unit_price: number
  line_total: number
  line_discount_percent: number
}

type ReceiptPayload = {
  ok: boolean
  error?: string
  invoice_number?: string
  invoice_date?: string
  customer_name?: string
  total_amount?: number
  total_paid?: number
  currency?: string
  payment_status?: string
  lines?: ReceiptLine[]
  qr_payload?: string
  verification_sig?: string
  receipt_slug?: string
}

export default function ThermalReceiptPage() {
  const { receiptRef } = useParams<{ receiptRef: string }>()
  const qrCanvasRef = useRef<HTMLCanvasElement>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: queryKeys.commercial.receipt(receiptRef ?? ''),
    enabled: !!receiptRef,
    queryFn: async (): Promise<ReceiptPayload> => {
      const { data: row, error: rpcErr } = await wholesaleDb.rpc('get_thermal_receipt', {
        p_receipt_slug: receiptRef,
      })
      if (rpcErr) throw rpcErr
      return row as ReceiptPayload
    },
  })

  useEffect(() => {
    if (!data?.ok || !data.qr_payload || !qrCanvasRef.current) return
    void QRCode.toCanvas(qrCanvasRef.current, data.qr_payload, {
      width: 160,
      margin: 1,
      errorCorrectionLevel: 'M',
    })
  }, [data?.ok, data?.qr_payload])

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner size="md" />
      </div>
    )
  }

  if (error || !data?.ok) {
    return (
      <div className="p-8 text-center">
        <p className="text-[#F06292] font-medium">Receipt not found</p>
        <Link to="/sales/quick-invoice" className="text-sm text-[#31C48D] mt-2 inline-block">
          ← Back to POS
        </Link>
      </div>
    )
  }

  const lines = data.lines ?? []

  return (
    <div className="thermal-receipt-shell min-h-screen bg-[#F7F9FB] py-6 print:bg-white print:py-0">
      <style>{`
        @media print {
          body * { visibility: hidden; }
          .thermal-receipt-shell, .thermal-receipt-shell * { visibility: visible; }
          .thermal-receipt-shell { position: absolute; left: 0; top: 0; width: 80mm; }
          .no-print { display: none !important; }
        }
        .thermal-paper {
          width: 80mm;
          max-width: 80mm;
          font-family: ui-monospace, monospace;
          font-size: 11px;
          line-height: 1.35;
          color: #000;
        }
      `}</style>

      <div className="no-print flex justify-center gap-2 mb-4">
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          <Printer className="w-4 h-4 mr-1.5" />
          Print 80mm
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/sales/quick-invoice">Back to POS</Link>
        </Button>
      </div>

      <div className="flex justify-center">
        <article className="thermal-paper bg-white border border-[#E0E3E6] shadow-sm p-3 print:border-0 print:shadow-none">
          <header className="text-center border-b border-dashed border-black pb-2 mb-2">
            <p className="font-bold text-sm tracking-wide">HIFE WHOLESALE</p>
            <p className="text-[10px]">Tax invoice / receipt</p>
          </header>

          <p className="font-bold">{data.invoice_number}</p>
          <p className="text-[10px]">{formatDate(data.invoice_date!)}</p>
          <p className="mt-1 truncate">{data.customer_name}</p>
          <p className="text-[10px] uppercase mt-1">{data.payment_status}</p>

          <div className="border-t border-dashed border-black my-2 pt-1 space-y-1">
            {lines.map((line, i) => (
              <div key={i} className="flex justify-between gap-1">
                <span className="truncate flex-1">{line.brand_name ?? 'Item'}</span>
                <span className="tabular-nums shrink-0">
                  {formatCurrency(line.line_total, data.currency ?? 'USD')}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-black pt-1 font-bold flex justify-between">
            <span>TOTAL</span>
            <span>{formatCurrency(data.total_amount ?? 0, data.currency ?? 'USD')}</span>
          </div>
          <div className="flex justify-between text-[10px]">
            <span>Paid</span>
            <span>{formatCurrency(data.total_paid ?? 0, data.currency ?? 'USD')}</span>
          </div>

          <footer className="mt-3 pt-2 border-t border-dashed border-black text-center">
            <canvas ref={qrCanvasRef} className="mx-auto" />
            <p className="text-[9px] mt-1 break-all">Verify: {data.verification_sig?.slice(0, 16)}…</p>
            <p className="text-[8px] text-[#6B7280] mt-1">Signed QR — do not alter receipt</p>
            <p className="text-[8px] font-mono mt-1">{data.receipt_slug}</p>
          </footer>
        </article>
      </div>
    </div>
  )
}
