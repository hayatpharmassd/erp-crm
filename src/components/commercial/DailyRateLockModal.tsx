import { useState } from 'react'
import { Lock, AlertTriangle } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import type { PosCurrencyGuard } from '@/lib/commercial/usePosCurrencyGuard'
import { useConfirmPosDailyRate } from '@/lib/commercial/usePosCurrencyGuard'
import { formatDateTime } from '@/lib/utils'

type Props = {
  guard: PosCurrencyGuard
  onUnlocked?: () => void
}

export default function DailyRateLockModal({ guard, onUnlocked }: Props) {
  const confirm = useConfirmPosDailyRate()
  const [rate, setRate] = useState(guard.locked_rate ? String(guard.locked_rate) : '')

  if (guard.sales_allowed) return null

  return (
    <Modal title="Daily rate lock required" onClose={() => {}} wide blocking>
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg border border-[#F06292]/40 bg-[#F06292]/5 p-4">
          <AlertTriangle className="w-5 h-5 text-[#F06292] shrink-0 mt-0.5" />
          <div className="text-sm text-[#1F2937]">
            <p className="font-semibold">POS sales are gridlocked</p>
            <p className="text-[#6B7280] mt-1">
              The SSP/USD rate has not been refreshed in over 12 hours, or today&apos;s lock is missing.
              All POS totals must use a single confirmed rate before any sale can post.
            </p>
            {guard.last_forex_updated_at ? (
              <p className="text-xs text-[#6B7280] mt-2">
                Last forex update: {formatDateTime(guard.last_forex_updated_at)}
                {guard.hours_since_forex_update > 0 ? ` (${guard.hours_since_forex_update}h ago)` : ''}
              </p>
            ) : null}
          </div>
        </div>

        {guard.can_confirm_rate ? (
          <div className="rounded-lg border border-[#E0E3E6] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-[#1F2937]">
              <Lock className="w-4 h-4 text-[#31C48D]" />
              Admin: confirm today&apos;s locked rate
            </div>
            <div>
              <Label className="text-xs">SSP per 1 USD</Label>
              <Input
                type="number"
                min={1}
                step="0.01"
                className="mt-1 font-mono"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </div>
            <Button
              className="w-full bg-[#31C48D] hover:bg-[#2aa87a] text-white"
              disabled={confirm.isPending || !rate || Number(rate) <= 0}
              onClick={() => {
                confirm.mutate(Number(rate), {
                  onSuccess: () => onUnlocked?.(),
                })
              }}
            >
              {confirm.isPending ? <Spinner size="sm" /> : 'Lock rate & unlock POS'}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-[#6B7280] text-center py-2">
            Contact an admin or finance lead to confirm today&apos;s exchange rate.
          </p>
        )}
      </div>
    </Modal>
  )
}
