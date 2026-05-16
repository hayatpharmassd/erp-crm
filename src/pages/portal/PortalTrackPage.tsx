import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Package, Truck } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls } from '@/lib/erpTheme'
import { formatDateTime } from '@/lib/utils'

type TrackingPayload = {
  found: boolean
  customer_name?: string
  active_deliveries?: Array<{
    manifest_number: string
    status: string
    dispatched_at: string | null
    vehicle_label: string | null
    sequence_no: number
    stop_status: string
    document_number: string
  }>
  recent_deliveries?: Array<{
    manifest_number: string
    delivered_at: string | null
    document_number: string
  }>
}

export default function PortalTrackPage() {
  const { slug = '' } = useParams()

  const { data, isLoading } = useQuery({
    queryKey: ['portal', 'track', slug],
    enabled: Boolean(slug),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_portal_delivery_tracking', {
        p_slug: slug,
      })
      if (error) throw error
      return row as TrackingPayload
    },
    refetchInterval: 30_000,
  })

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0f172a] to-[#1e293b] p-4">
      <div className="max-w-lg mx-auto pt-8">
        <div className="flex items-center gap-2 text-[#31C48D] mb-6">
          <Package className="w-6 h-6" />
          <span className="text-xs font-bold uppercase tracking-widest">Delivery tracking</span>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="md" />
          </div>
        ) : !data?.found ? (
          <div className={erpCardCls + ' p-6 text-center'}>
            <p className="text-sm text-[#6B7280]">Tracking link not found or expired.</p>
            <Link to="/portal/login" className="text-sm text-[#31C48D] mt-4 inline-block hover:underline">
              Customer portal sign in
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-white">
              <p className="text-sm text-white/70">Shipments for</p>
              <h1 className="text-xl font-bold">{data.customer_name}</h1>
            </div>

            <div className={erpCardCls + ' p-4 space-y-3'}>
              <p className="text-xs font-semibold uppercase tracking-widest text-[#6B7280] flex items-center gap-1">
                <Truck className="w-4 h-4" />
                On the way
              </p>
              {(data.active_deliveries ?? []).length === 0 ? (
                <p className="text-sm text-[#6B7280]">No active deliveries right now.</p>
              ) : (
                (data.active_deliveries ?? []).map((d, i) => (
                  <div
                    key={`${d.manifest_number}-${d.document_number}-${i}`}
                    className="rounded-lg border border-[#E0E3E6] p-3 text-sm"
                  >
                    <p className="font-medium">{d.document_number}</p>
                    <p className="text-xs text-[#6B7280] mt-1">
                      Manifest {d.manifest_number} · {d.status.replace(/_/g, ' ')}
                      {d.vehicle_label ? ` · ${d.vehicle_label}` : ''}
                    </p>
                    {d.dispatched_at ? (
                      <p className="text-xs text-[#6B7280] mt-0.5">
                        Dispatched {formatDateTime(d.dispatched_at)}
                      </p>
                    ) : null}
                  </div>
                ))
              )}
            </div>

            {(data.recent_deliveries ?? []).length > 0 ? (
              <div className={erpCardCls + ' p-4 space-y-2'}>
                <p className="text-xs font-semibold uppercase tracking-widest text-[#6B7280]">Recently delivered</p>
                {(data.recent_deliveries ?? []).map((d, i) => (
                  <p key={i} className="text-sm text-[#6B7280]">
                    {d.document_number} · {d.manifest_number}
                    {d.delivered_at ? ` · ${formatDateTime(d.delivered_at)}` : ''}
                  </p>
                ))}
              </div>
            ) : null}

            <Link to="/portal/login" className="text-xs text-white/60 hover:text-white block text-center">
              Sign in to your B2B portal
            </Link>
          </div>
        )}
      </div>
    </div>
  )
}
