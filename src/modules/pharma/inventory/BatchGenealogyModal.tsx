import { useQuery } from '@tanstack/react-query'
import Modal from '@/components/ui/Modal'
import Spinner from '@/components/ui/Spinner'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/utils'

interface GenealogyEvent {
  stage: string
  occurred_at: string
  qty: number | null
  reason_code: string | null
  reference_type: string | null
  reference_id: string | null
}

interface Props {
  batchId: string
  label?: string
  onClose: () => void
}

export default function BatchGenealogyModal({ batchId, label, onClose }: Props) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['pharma_batch_genealogy', batchId],
    queryFn: async () => {
      const { data: payload, error: rpcError } = await (
        supabase.rpc as (name: string, args: Record<string, string>) => ReturnType<typeof supabase.rpc>
      )('get_pharma_batch_genealogy', {
        p_batch_id: batchId,
      })
      if (rpcError) throw rpcError
      const events = (payload as { events?: GenealogyEvent[] })?.events ?? []
      return events as GenealogyEvent[]
    },
  })

  return (
    <Modal title="Batch genealogy" onClose={onClose} wide>
      <p className="mb-3 text-xs text-neutral-600">
        Traceability path for batch {label ? <strong className="text-neutral-900">{label}</strong> : null}{' '}
        <code className="rounded border border-neutral-200 bg-neutral-50 px-1 text-[10px]">{batchId.slice(0, 8)}…</code>{' '}
        — Import → Warehouse → Delivery (GxP).
      </p>
      {isLoading ? (
        <LoadingCenter />
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : !data?.length ? (
        <p className="text-sm text-neutral-600">No genealogy events recorded for this batch yet.</p>
      ) : (
        <ol className="space-y-2 text-xs font-sans">
          {data.map((ev, idx) => (
            <li
              key={`${ev.stage}-${ev.occurred_at}-${idx}`}
              className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-2"
            >
              <span className="font-semibold capitalize text-neutral-900">{ev.stage.replace(/_/g, ' ')}</span>
              <span className="tabular-nums text-neutral-600">{formatDateTime(ev.occurred_at)}</span>
              {ev.qty != null ? (
                <span className="w-full text-neutral-700">
                  Qty {Number(ev.qty).toLocaleString()} LSU
                  {ev.reason_code ? ` · ${ev.reason_code}` : ''}
                </span>
              ) : null}
              {ev.reference_type ? (
                <span className="w-full text-[10px] text-neutral-500">
                  {ev.reference_type} {ev.reference_id?.slice(0, 8)}…
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </Modal>
  )
}

function LoadingCenter() {
  return (
    <div className="flex justify-center py-8">
      <Spinner size="md" />
    </div>
  )
}
