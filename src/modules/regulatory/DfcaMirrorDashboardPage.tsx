import { useQuery } from '@tanstack/react-query'
import { Building2, Eye, Package } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'

type MirrorPayload = {
  as_of: string
  summary: {
    products_total: number
    authorized_count: number
    pending_notification_count: number
    seized_recalled_count: number
    submissions_over_180_days: number
  }
  submission_timeline: Array<{
    dossier_code: string
    brand_name: string
    manufacturer_name: string | null
    days_since_application: number
    status: string
    notification_number: string | null
  }>
  active_batches: Array<{
    stock_batch_id: string
    brand_name: string
    batch_number: string
    expiry_date: string | null
    regulatory_status: string
    coa_verified: boolean
    ma_verified: boolean
  }>
}

export default function DfcaMirrorDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.regulatory.dfcaMirror(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_dfca_mirror_snapshot')
      if (error) throw error
      return row as MirrorPayload
    },
    refetchInterval: 60_000,
  })

  const s = data?.summary

  return (
    <div className="max-w-6xl mx-auto space-y-4 p-1">
      <header className={erpCardCls + ' p-5 border-l-4 border-l-[#1e3a5f]'}>
        <h1 className="text-xl font-semibold flex items-center gap-2 text-[#1e3a5f]">
          <Eye className="w-5 h-5" />
          DFCA mirror
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Read-only regulator view — what the Drugs & Food Control Authority would see if granted portal access.
        </p>
      </header>

      {isLoading || !s ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'SKUs on file', value: s.products_total, icon: Package },
              { label: 'Authorized import', value: s.authorized_count, icon: Building2 },
              { label: 'Pending notification', value: s.pending_notification_count, icon: Package },
              {
                label: 'Silent > 180 days',
                value: s.submissions_over_180_days,
                icon: Eye,
                alert: s.submissions_over_180_days > 0,
              },
            ].map((card) => (
              <div
                key={card.label}
                className={cn(erpCardCls, 'p-4', card.alert && 'border-amber-400 bg-amber-50/50')}
              >
                <p className={erpMetricLabelCls}>{card.label}</p>
                <p className="text-2xl font-bold mt-1">{card.value}</p>
              </div>
            ))}
          </div>

          <div className={erpCardCls + ' p-4'}>
            <p className="font-semibold mb-3">Submission timeline</p>
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {(data.submission_timeline ?? []).length === 0 ? (
                <p className="text-sm text-[#6B7280]">No dossier submissions recorded.</p>
              ) : (
                data.submission_timeline.map((row) => (
                  <div
                    key={row.dossier_code}
                    className={cn(
                      'flex justify-between gap-2 text-sm border-b border-[#E0E3E6] pb-2',
                      row.days_since_application >= 180 && row.status !== 'authorized' && 'text-amber-900',
                    )}
                  >
                    <span>
                      <strong>{row.brand_name}</strong> · {row.dossier_code}
                      {row.manufacturer_name ? ` · ${row.manufacturer_name}` : ''}
                    </span>
                    <span className="tabular-nums shrink-0">{row.days_since_application}d · {row.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className={erpCardCls + ' p-4 overflow-x-auto'}>
            <p className="font-semibold mb-3">Active batches (compliance)</p>
            <table className="w-full text-sm">
              <thead className="bg-[#F7F9FB]">
                <tr>
                  <th className="px-3 py-2 text-left">Product</th>
                  <th className="px-3 py-2 text-left">Batch</th>
                  <th className="px-3 py-2 text-left">Expiry</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-center">CoA</th>
                  <th className="px-3 py-2 text-center">MA</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(data.active_batches ?? []).slice(0, 50).map((b) => (
                  <tr key={b.stock_batch_id}>
                    <td className="px-3 py-2">{b.brand_name}</td>
                    <td className="px-3 py-2 font-mono text-xs">{b.batch_number}</td>
                    <td className="px-3 py-2">{b.expiry_date?.slice(0, 10) ?? '—'}</td>
                    <td className="px-3 py-2">
                      <RegulatoryStatusBadge status={b.regulatory_status} />
                    </td>
                    <td className="px-3 py-2 text-center">{b.coa_verified ? '✓' : '✗'}</td>
                    <td className="px-3 py-2 text-center">{b.ma_verified ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
