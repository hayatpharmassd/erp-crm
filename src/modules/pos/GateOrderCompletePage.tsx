import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { erpCardCls, ERP_POSITIVE } from '@/lib/erpTheme'

export default function GateOrderCompletePage() {
  const [params] = useSearchParams()
  const orderRef = params.get('ref') ?? ''
  const invoiceNumber = params.get('inv') ?? ''
  const printManifest = params.get('pm') === '1'
  const printDelivery = params.get('pd') === '1'

  return (
    <div className="min-h-full flex items-center justify-center p-6" style={{ background: '#F7F9FB' }}>
      <div className={erpCardCls + ' max-w-md w-full text-left space-y-4'}>
        <CheckCircle2 className="w-12 h-12" style={{ color: ERP_POSITIVE }} />
        <h1 className="text-xl font-semibold text-[#1F2937]">Order sent to cashier</h1>
        <p className="text-sm text-[#6B7280]">
          Invoice <span className="font-mono font-medium">{invoiceNumber}</span> is in the payment queue.
          Packing and manifest print only after the cashier confirms cash.
        </p>
        <div className="rounded-lg bg-[#F7F9FB] p-3 text-xs font-mono text-[#6B7280]">
          Ref: {orderRef}
        </div>
        <div className="text-sm space-y-1 border-t pt-3">
          <p className="font-medium text-[#1F2937] flex items-center gap-1">
            <Printer className="w-4 h-4" /> Print suite (queued)
          </p>
          <p className={printManifest ? 'text-[#31C48D]' : 'text-[#9CA3AF]'}>
            {printManifest ? '✓' : '○'} Manifest & delivery note — on cashier release
          </p>
          <p className={printDelivery ? 'text-[#31C48D]' : 'text-[#9CA3AF]'}>
            {printDelivery ? '✓' : '○'} Delivery note copy
          </p>
          {!printManifest && !printDelivery ? (
            <p className="text-[10px] text-[#6B7280]">In-person pickup — print suite off (default)</p>
          ) : null}
        </div>
        <Button className="w-full bg-[#31C48D] text-white" asChild>
          <Link to="/pos/agent">Back to agent desk</Link>
        </Button>
      </div>
    </div>
  )
}
