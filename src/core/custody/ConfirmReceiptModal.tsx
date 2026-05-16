import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Modal from '../../components/ui/Modal'
import ConfirmModal from '../../components/ui/ConfirmModal'
import { useConfirmCustody } from './useConfirmCustody'
import { useAuth } from '../../hooks/useAuth'
import { formatUSD, formatSSP } from '../../lib/utils'
import type { CustodySubmissionRow } from './useCustodySubmissions'

interface Props {
  submission: CustodySubmissionRow
  onClose: () => void
}

export default function ConfirmReceiptModal({ submission, onClose }: Props) {
  const { user } = useAuth()
  const mutation = useConfirmCustody()

  const [actualUsd, setActualUsd] = useState(String(submission.amount_usd))
  const [actualSsp, setActualSsp] = useState(String(submission.amount_ssp))
  const [note, setNote]           = useState('')
  const [error, setError]         = useState<string | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)

  const usd = parseFloat(actualUsd) || 0
  const ssp = parseFloat(actualSsp) || 0
  const hasDiscrepancy = usd !== submission.amount_usd || ssp !== submission.amount_ssp

  async function handleConfirm() {
    setError(null)
    setShowConfirm(false)
    try {
      await mutation.mutateAsync({
        submission_id:    submission.id,
        confirmed_by_id:  user!.id,
        actual_usd:       usd,
        actual_ssp:       ssp,
        discrepancy_note: note.trim() || null,
        to_profile_id:    submission.to_profile_id,
      })
      onClose()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to confirm')
    }
  }

  const fromName = submission.from_profile?.full_name || submission.from_profile?.email || 'WM'

  return (
    <>
      <Modal
        title="Confirm Cash Receipt"
        onClose={onClose}
        footer={
          <>
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button onClick={() => setShowConfirm(true)} disabled={mutation.isPending}>
              {mutation.isPending ? 'Confirming…' : 'Confirm Receipt'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3 text-sm">
            <p className="font-medium mb-2">Submission from {fromName}</p>
            <div className="grid grid-cols-2 gap-2 text-muted-foreground">
              <span>Submitted USD:</span>
              <span className="font-mono tabular-nums text-right">{formatUSD(submission.amount_usd)}</span>
              <span>Submitted SSP:</span>
              <span className="font-mono tabular-nums text-right">{formatSSP(submission.amount_ssp)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Actual USD received</Label>
              <Input type="number" min="0" step="0.01" value={actualUsd} onChange={(e) => setActualUsd(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Actual SSP received</Label>
              <Input type="number" min="0" step="0.01" value={actualSsp} onChange={(e) => setActualSsp(e.target.value)} />
            </div>
          </div>

          {hasDiscrepancy && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-800 dark:text-amber-300">
              Amounts differ from submitted — this will be flagged as a discrepancy.
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Note (optional)</Label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="w-full rounded-md border border-border bg-background text-foreground px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring resize-none"
              placeholder="Discrepancy reason or notes…"
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      </Modal>

      {showConfirm && (
        <ConfirmModal
          title="Confirm Receipt"
          confirmLabel="Confirm"
          variant={hasDiscrepancy ? 'warning' : 'default'}
          isPending={mutation.isPending}
          onConfirm={handleConfirm}
          onCancel={() => setShowConfirm(false)}
        >
          <div className="rounded-lg bg-muted/50 p-3 space-y-1 text-xs">
            <div className="flex justify-between"><span className="text-muted-foreground">From:</span><span>{fromName}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Submitted USD:</span><span className="font-mono tabular-nums">{formatUSD(submission.amount_usd)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Actual USD:</span><span className="font-mono tabular-nums">{formatUSD(usd)}</span></div>
            {(submission.amount_ssp > 0 || ssp > 0) && (
              <div className="flex justify-between"><span className="text-muted-foreground">Actual SSP:</span><span className="font-mono tabular-nums">{formatSSP(ssp)}</span></div>
            )}
            {hasDiscrepancy && (
              <p className="text-amber-600 mt-1">Amounts differ — will be flagged as a discrepancy.</p>
            )}
          </div>
        </ConfirmModal>
      )}
    </>
  )
}
