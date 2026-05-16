import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { formatCurrency, formatDateTime } from '@/lib/utils'

type Props = {
  documentId: string
  documentType: 'quotation' | 'proforma'
  totalUsd: number
}

type QuoteFx = {
  quote_locked_rate: number | null
  quote_expires_at: string | null
  payable_ssp_total: number | null
}

export default function DocumentQuoteFxPanel({ documentId, documentType, totalUsd }: Props) {
  const qc = useQueryClient()

  const { data, isLoading, refetch } = useQuery({
    queryKey: queryKeys.finance.documentQuoteFx(documentId),
    queryFn: async (): Promise<QuoteFx> => {
      const { data: row, error } = await wholesaleDb
        .from('sales_documents')
        .select('quote_locked_rate, quote_expires_at, payable_ssp_total')
        .eq('id', documentId)
        .single()
      if (error) throw error
      return row as QuoteFx
    },
  })

  const refresh = useMutation({
    mutationFn: async () => {
      const { error } = await wholesaleDb.rpc('refresh_sales_document_quote_fx', {
        p_document_id: documentId,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Live rate lock applied — quote refreshed (4h expiry)')
      void qc.invalidateQueries({ queryKey: queryKeys.finance.documentQuoteFx(documentId) })
      void qc.invalidateQueries({ queryKey: ['sales_documents'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Rate lock failed'),
  })

  const expired =
    data?.quote_expires_at != null && new Date(data.quote_expires_at).getTime() < Date.now()

  if (isLoading) return <Spinner size="sm" />

  return (
    <div className="rounded-xl border-2 border-[#31C48D]/40 bg-gradient-to-br from-[#31C48D]/5 to-white p-4 space-y-3">
      <p className="text-[10px] font-semibold uppercase tracking-widest text-[#6B7280]">
        {documentType === 'quotation' ? 'Quotation' : 'Pro-forma'} — USD anchor & SSP payable
      </p>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#6B7280]">Total (functional USD)</p>
          <p className="text-2xl font-semibold tabular-nums">{formatCurrency(totalUsd, 'USD')}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-[#6B7280] uppercase tracking-wide">Payable in SSP</p>
          <p className="text-3xl font-bold text-[#1F2937] tabular-nums">
            {data?.payable_ssp_total != null
              ? formatCurrency(data.payable_ssp_total, 'SSP')
              : '—'}
          </p>
          {data?.quote_locked_rate ? (
            <p className="text-xs text-[#6B7280] mt-1 font-mono">
              @ {Number(data.quote_locked_rate).toLocaleString()} SSP/USD (live lock)
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Clock className="w-3.5 h-3.5 text-[#6B7280]" />
        {data?.quote_expires_at ? (
          <span className={expired ? 'text-[#F06292] font-medium' : 'text-[#6B7280]'}>
            Quote expires {formatDateTime(data.quote_expires_at)}
            {expired ? ' — expired, refresh rate' : ''}
          </span>
        ) : (
          <span className="text-[#6B7280]">No rate lock yet — refresh before sending to customer</span>
        )}
        <Button
          size="sm"
          variant="outline"
          className="ml-auto h-7 text-xs"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
        >
          <RefreshCw className={`w-3 h-3 mr-1 ${refresh.isPending ? 'animate-spin' : ''}`} />
          Lock live rate (4h)
        </Button>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => void refetch()}>
          Reload
        </Button>
      </div>
    </div>
  )
}
