import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'

export type SecurityOverrideAction = 'discount_over_10' | 'delete_paid_invoice'

type Props = {
  action: SecurityOverrideAction
  targetType: string
  targetId?: string
  title: string
  description: string
  onClose: () => void
  onApproved: (overrideId: string) => void
}

export default function AdminOverrideModal({
  action,
  targetType,
  targetId,
  title,
  description,
  onClose,
  onApproved,
}: Props) {
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setError(null)
    setPending(true)
    try {
      const { data, error: rpcErr } = await wholesaleDb.rpc('record_security_override', {
        p_action: action,
        p_target_type: targetType,
        p_target_id: targetId ?? null,
        p_reason: reason.trim(),
        p_metadata: {},
      })
      if (rpcErr) throw rpcErr
      if (!data) throw new Error('Override not recorded')
      onApproved(data as string)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Override failed')
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex gap-3 rounded-lg border border-amber-300/60 bg-amber-50 p-4">
          <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />
          <p className="text-sm text-[#1F2937]">{description}</p>
        </div>
        <div>
          <Label className="text-xs">Admin justification (min 8 characters)</Label>
          <textarea
            className="mt-1 w-full rounded-md border border-[#E0E3E6] px-3 py-2 text-sm min-h-[80px]"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Document why this gridlock is being overridden…"
          />
        </div>
        {error ? <p className="text-xs text-[#F06292]">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            className="bg-[#1F2937] text-white hover:bg-[#111827]"
            disabled={pending || reason.trim().length < 8}
            onClick={() => void submit()}
          >
            {pending ? <Spinner size="sm" /> : 'Authorize override'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
