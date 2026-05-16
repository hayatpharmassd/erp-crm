import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCircle2, MapPin, Snowflake, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { erpCardCls } from '@/lib/erpTheme'
import { cn, formatDate } from '@/lib/utils'

type StopRow = {
  id: string
  sequence_no: number
  status: string
  sales_document_id: string
  recipient_name: string | null
  delivery_temp_celsius: number | null
  delivered_at: string | null
  sales_documents: {
    document_number: string
    customers: { name: string } | null
  } | null
}

type ManifestRow = {
  id: string
  manifest_number: string
  status: string
  departed_at: string | null
  fleet_vehicles: { label: string; is_refrigerated: boolean } | null
  profiles: { full_name: string } | null
}

export default function DriverManifestPage() {
  const { manifestId } = useParams<{ manifestId: string }>()
  const qc = useQueryClient()

  const [recipient, setRecipient] = useState('')
  const [tempC, setTempC] = useState('')
  const [activeStopId, setActiveStopId] = useState<string | null>(null)

  const { data: manifest, isLoading: manifestLoading } = useQuery({
    queryKey: ['dispatch_manifest', manifestId],
    enabled: !!manifestId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('dispatch_manifests')
        .select(
          `id, manifest_number, status, departed_at,
           fleet_vehicles(label, is_refrigerated),
           profiles:profiles!dispatch_manifests_driver_profile_id_fkey(full_name)`,
        )
        .eq('id', manifestId!)
        .single()
      if (error) throw error
      return data as unknown as ManifestRow
    },
  })

  const { data: stops = [], isLoading: stopsLoading } = useQuery({
    queryKey: ['manifest_stops', manifestId],
    enabled: !!manifestId,
    queryFn: async () => {
      const { data, error } = await wholesaleDb
        .from('manifest_stops')
        .select(
          `id, sequence_no, status, sales_document_id, recipient_name, delivery_temp_celsius, delivered_at,
           sales_documents(document_number, customers(name))`,
        )
        .eq('manifest_id', manifestId!)
        .order('sequence_no')
      if (error) throw error
      return (data ?? []) as unknown as StopRow[]
    },
  })

  const { data: coldByStop = {} } = useQuery({
    queryKey: ['manifest_stops_cold', manifestId, stops.map((s) => s.id).join(',')],
    enabled: stops.length > 0,
    queryFn: async () => {
      const out: Record<string, boolean> = {}
      for (const s of stops) {
        const { data, error } = await wholesaleDb.rpc('sales_document_requires_cold_chain', {
          p_document_id: s.sales_document_id,
        })
        if (!error) out[s.id] = Boolean(data)
      }
      return out
    },
  })

  const confirmPod = useMutation({
    mutationFn: async (stopId: string) => {
      const { error } = await wholesaleDb.rpc('confirm_manifest_stop_pod', {
        p_stop_id: stopId,
        p_recipient_name: recipient.trim(),
        p_delivery_temp_celsius: tempC ? parseFloat(tempC) : null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Delivery confirmed')
      setRecipient('')
      setTempC('')
      setActiveStopId(null)
      void qc.invalidateQueries({ queryKey: ['manifest_stops', manifestId] })
      void qc.invalidateQueries({ queryKey: ['logistics_dashboard'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'POD failed'),
  })

  if (!manifestId) {
    return <p className="p-8 text-sm text-[#6B7280]">Invalid manifest.</p>
  }

  const loading = manifestLoading || stopsLoading
  const pending = stops.filter((s) => s.status === 'pending')
  const activeStop = stops.find((s) => s.id === activeStopId)
  const canPod =
    manifest?.status === 'in_transit' || manifest?.status === 'dispatched'

  return (
    <div className="max-w-lg mx-auto min-h-screen bg-[#F7F9FB] pb-8 text-[#1F2937]">
      <header className="bg-white border-b border-[#E0E3E6] px-4 py-4 sticky top-0 z-10">
        <Link to="/logistics/dashboard" className="text-xs text-[#31C48D] hover:underline">
          ← Logistics
        </Link>
        <h1 className="text-lg font-semibold mt-2 flex items-center gap-2">
          <Truck className="w-5 h-5" />
          {manifest?.manifest_number ?? 'Manifest'}
        </h1>
        <p className="text-xs text-[#6B7280] capitalize">
          {manifest?.status?.replace(/_/g, ' ')} · {manifest?.fleet_vehicles?.label}
        </p>
      </header>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="p-4 space-y-4">
          {manifest?.status === 'draft' ? (
            <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Trip not dispatched yet — logistics must dispatch before POD capture.
            </p>
          ) : null}

          {stops.map((stop) => {
            const cold = coldByStop[stop.id]
            const isDelivered = stop.status === 'delivered'
            return (
              <article
                key={stop.id}
                className={cn(
                  erpCardCls,
                  'p-4 text-left',
                  isDelivered && 'opacity-75',
                  activeStopId === stop.id && 'ring-2 ring-[#31C48D]',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-[#6B7280]">Stop {stop.sequence_no}</p>
                    <p className="font-medium flex items-center gap-1">
                      <MapPin className="w-4 h-4" />
                      {stop.sales_documents?.document_number}
                    </p>
                    <p className="text-sm text-[#6B7280]">
                      {stop.sales_documents?.customers?.name}
                    </p>
                  </div>
                  {cold ? (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase bg-sky-100 text-sky-800 px-2 py-0.5 rounded-full">
                      <Snowflake className="w-3 h-3" />
                      Cold
                    </span>
                  ) : null}
                </div>

                {isDelivered ? (
                  <div className="mt-3 text-sm border-t border-[#E0E3E6] pt-3">
                    <p className="flex items-center gap-1 text-[#31C48D]">
                      <CheckCircle2 className="w-4 h-4" />
                      Delivered
                    </p>
                    <p className="text-[#6B7280] text-xs mt-1">
                      {stop.recipient_name}
                      {stop.delivered_at ? ` · ${formatDate(stop.delivered_at)}` : ''}
                      {stop.delivery_temp_celsius != null
                        ? ` · ${stop.delivery_temp_celsius}°C`
                        : ''}
                    </p>
                  </div>
                ) : canPod ? (
                  <Button
                    className="w-full mt-3"
                    size="sm"
                    variant={activeStopId === stop.id ? 'default' : 'outline'}
                    onClick={() => {
                      setActiveStopId(stop.id)
                      setRecipient('')
                      setTempC('')
                    }}
                  >
                    Confirm delivery
                  </Button>
                ) : null}
              </article>
            )
          })}

          {activeStop && canPod ? (
            <div className={cn(erpCardCls, 'p-4 space-y-3')}>
              <p className="text-sm font-medium">Proof of delivery</p>
              <div>
                <Label>Recipient name *</Label>
                <Input
                  className="mt-1"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="Name on signature"
                />
              </div>
              {coldByStop[activeStop.id] ? (
                <div>
                  <Label>Temp reading (°C) * — GDP 2–8</Label>
                  <Input
                    type="number"
                    step="0.1"
                    className="mt-1"
                    value={tempC}
                    onChange={(e) => setTempC(e.target.value)}
                    placeholder="e.g. 5.2"
                  />
                </div>
              ) : null}
              <Button
                className="w-full"
                disabled={confirmPod.isPending || !recipient.trim()}
                onClick={() => confirmPod.mutate(activeStop.id)}
              >
                {confirmPod.isPending ? 'Saving…' : 'Submit POD'}
              </Button>
            </div>
          ) : null}

          {pending.length === 0 && stops.length > 0 ? (
            <p className="text-center text-sm text-[#31C48D] font-medium py-4">
              All stops complete
            </p>
          ) : null}
        </div>
      )}
    </div>
  )
}
