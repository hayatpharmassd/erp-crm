import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MapContainer, Marker, Popup, TileLayer, Circle } from 'react-leaflet'
import L from 'leaflet'
import { toast } from 'sonner'
import { Layers, Radio, Snowflake, Truck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { supabase } from '@/lib/supabase'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn, formatCurrency } from '@/lib/utils'
import 'leaflet/dist/leaflet.css'
import './warRoomCluster.css'

type WarRoomManifest = {
  manifest_id: string
  manifest_number: string
  status: string
  vehicle_label: string
  driver_name: string
  goods_value_usd: number
  cold_chain_alert: boolean
  map_lat: number | null
  map_lng: number | null
  next_stops: Array<{
    sequence_no: number
    customer_name: string
    document_number: string
    total_amount: number
    requires_cold_chain: boolean
  }>
}

type OrderCluster = {
  cluster_id: string
  center_lat: number
  center_lng: number
  order_count: number
  total_value_usd: number
  total_weight_kg: number
  requires_cold_chain: boolean
  sales_document_ids: string[]
}

const greenIcon = new L.DivIcon({
  className: 'fleet-marker',
  html: '<div style="width:14px;height:14px;border-radius:50%;background:#31C48D;border:2px solid white;box-shadow:0 0 6px rgba(0,0,0,.3)"></div>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
})

const redIcon = new L.DivIcon({
  className: 'fleet-marker',
  html: '<div style="width:14px;height:14px;border-radius:50%;background:#F06292;border:2px solid white;box-shadow:0 0 6px rgba(0,0,0,.3)"></div>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
})

export default function FleetWarRoomPage() {
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedCluster, setSelectedCluster] = useState<OrderCluster | null>(null)
  const [vehicleId, setVehicleId] = useState('')
  const [driverId, setDriverId] = useState('')
  const [manifestNum, setManifestNum] = useState('')

  const { data, isLoading, refetch } = useQuery({
    queryKey: queryKeys.logistics.warRoom(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_fleet_war_room_snapshot')
      if (error) throw error
      return row as { manifests: WarRoomManifest[] }
    },
    refetchInterval: 20_000,
  })

  const { data: sweep, refetch: refetchSweep } = useQuery({
    queryKey: queryKeys.logistics.clusterSweep(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_order_cluster_sweep')
      if (error) throw error
      return row as { clusters: OrderCluster[] }
    },
    refetchInterval: 30_000,
  })

  const { data: vehicles = [] } = useQuery({
    queryKey: ['logistics_vehicles'],
    queryFn: async () => {
      const { data: rows, error } = await wholesaleDb
        .from('fleet_vehicles')
        .select('id, label, is_refrigerated')
        .order('label')
      if (error) throw error
      return rows ?? []
    },
  })

  const { data: drivers = [] } = useQuery({
    queryKey: ['logistics_drivers'],
    queryFn: async (): Promise<Array<{ id: string; full_name: string | null; email: string | null }>> => {
      const { data: rows, error } = await wholesaleDb
        .from('profiles')
        .select('id, full_name, email')
        .in('app_role', ['sales_representative', 'marketing_representative', 'operations_manager'])
        .eq('status', 'active')
        .order('full_name')
      if (error) throw error
      return rows ?? []
    },
  })

  const dispatchWithSms = useMutation({
    mutationFn: async (manifestId: string) => {
      const { data: res, error } = await wholesaleDb.rpc('mark_manifest_dispatched', {
        p_manifest_id: manifestId,
      })
      if (error) throw error
      const smsQueued = (res as { sms_queued?: number })?.sms_queued ?? 0
      try {
        await supabase.functions.invoke('manifest-dispatch-sms')
      } catch {
        /* stub mode ok */
      }
      return { sms_queued: smsQueued }
    },
    onSuccess: (r) => {
      toast.success(`Manifest dispatched — ${r.sms_queued} SMS nudge(s) queued`)
      void qc.invalidateQueries({ queryKey: queryKeys.logistics.warRoom() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Dispatch failed'),
  })

  const createClusterManifest = useMutation({
    mutationFn: async (cluster: OrderCluster) => {
      if (!vehicleId || !driverId) throw new Error('Select vehicle and driver')
      const { data: res, error } = await wholesaleDb.rpc('create_cluster_manifest', {
        p_sales_document_ids: cluster.sales_document_ids,
        p_vehicle_id: vehicleId,
        p_driver_profile_id: driverId,
        p_manifest_number: manifestNum.trim() || null,
      })
      if (error) throw error
      return res as { manifest_number: string; stops_assigned: number }
    },
    onSuccess: (r) => {
      toast.success(`Cluster manifest ${r.manifest_number} — ${r.stops_assigned} stops assigned`)
      setSelectedCluster(null)
      void qc.invalidateQueries({ queryKey: queryKeys.logistics.warRoom() })
      void qc.invalidateQueries({ queryKey: queryKeys.logistics.clusterSweep() })
      void refetchSweep()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Manifest failed'),
  })

  const manifests = data?.manifests ?? []
  const clusters = sweep?.clusters ?? []
  const selected = manifests.find((m) => m.manifest_id === selectedId) ?? manifests[0] ?? null

  const mapCenter = useMemo((): [number, number] => {
    const withCoords = [
      ...manifests.filter((m) => m.map_lat != null && m.map_lng != null),
      ...clusters.map((c) => ({ map_lat: c.center_lat, map_lng: c.center_lng })),
    ]
    if (!withCoords.length) return [4.85, 31.6]
    const lat =
      withCoords.reduce((s, m) => s + Number(m.map_lat), 0) / withCoords.length
    const lng =
      withCoords.reduce((s, m) => s + Number(m.map_lng), 0) / withCoords.length
    return [lat, lng]
  }, [manifests, clusters])

  return (
    <div className="min-h-full space-y-4" style={{ background: '#0f172a' }}>
      <header className="flex flex-wrap items-center justify-between gap-3 text-white px-1">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-white/50">Logistics intelligence</p>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Radio className="w-6 h-6 text-[#31C48D] animate-pulse" />
            Fleet war room
          </h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="border-white/20 text-white" asChild>
            <Link to="/logistics/dashboard">Command dashboard</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="border-white/20 text-white"
            onClick={() => {
              void refetch()
              void refetchSweep()
            }}
          >
            Refresh
          </Button>
        </div>
      </header>

      {isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-4 min-h-[32rem]">
          <div className="lg:col-span-2 rounded-xl overflow-hidden border border-white/10 h-[32rem] z-0 relative">
            <MapContainer center={mapCenter} zoom={11} className="h-full w-full" scrollWheelZoom>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {clusters.map((c) => (
                <Circle
                  key={c.cluster_id}
                  center={[c.center_lat, c.center_lng]}
                  radius={2000}
                  pathOptions={{
                    className: 'war-room-cluster-pulse',
                    fillColor: '#14b8a6',
                    fillOpacity: 0.15,
                    color: '#2dd4bf',
                    weight: 2,
                  }}
                  eventHandlers={{ click: () => setSelectedCluster(c) }}
                />
              ))}
              {manifests.map((m) =>
                m.map_lat != null && m.map_lng != null ? (
                  <Marker
                    key={m.manifest_id}
                    position={[Number(m.map_lat), Number(m.map_lng)]}
                    icon={m.cold_chain_alert ? redIcon : greenIcon}
                    eventHandlers={{ click: () => setSelectedId(m.manifest_id) }}
                  >
                    <Popup>
                      <strong>{m.manifest_number}</strong>
                      <br />
                      {m.driver_name} · {formatCurrency(m.goods_value_usd, 'USD')}
                    </Popup>
                  </Marker>
                ) : null,
              )}
            </MapContainer>
            {clusters.length > 0 ? (
              <div className="absolute top-3 left-3 z-[1000] rounded-lg bg-black/70 text-teal-300 text-xs px-3 py-2 flex items-center gap-2">
                <Layers className="w-4 h-4" />
                {clusters.length} cluster sweep zone{clusters.length === 1 ? '' : 's'} (5+ orders / 2km)
              </div>
            ) : null}
          </div>

          <div className="space-y-3">
            <p className="text-xs text-white/60 uppercase tracking-widest">Active vans</p>
            {manifests.length === 0 ? (
              <p className="text-sm text-white/50">No active manifests on the map.</p>
            ) : (
              manifests.map((m) => (
                <button
                  key={m.manifest_id}
                  type="button"
                  onClick={() => setSelectedId(m.manifest_id)}
                  className={cn(
                    'w-full text-left rounded-lg border p-3 transition-colors',
                    selected?.manifest_id === m.manifest_id
                      ? 'border-[#31C48D] bg-white'
                      : 'border-white/10 bg-white/5 text-white hover:bg-white/10',
                  )}
                >
                  <p className="font-semibold text-sm flex items-center gap-2">
                    <Truck className="w-4 h-4" />
                    {m.manifest_number}
                    {m.cold_chain_alert ? <Snowflake className="w-3 h-3 text-[#F06292]" /> : null}
                  </p>
                  <p className="text-xs opacity-70 mt-1">{m.driver_name} · {m.vehicle_label}</p>
                </button>
              ))
            )}

            {selected ? (
              <div className={erpCardCls + ' p-4'}>
                <p className={erpMetricLabelCls}>Van detail</p>
                <p className="font-semibold mt-1">{selected.driver_name}</p>
                <p className="text-sm text-[#6B7280]">
                  Goods on board: {formatCurrency(selected.goods_value_usd, 'USD')}
                </p>
                <p className="text-xs mt-2 font-medium">Next stops</p>
                <ol className="text-sm list-decimal list-inside mt-1 space-y-1">
                  {(selected.next_stops ?? []).map((s) => (
                    <li key={s.sequence_no}>
                      {s.customer_name} — {s.document_number}
                      {s.requires_cold_chain ? ' ❄' : ''}
                    </li>
                  ))}
                </ol>
                {selected.status === 'draft' ? (
                  <Button
                    size="sm"
                    className="w-full mt-3"
                    disabled={dispatchWithSms.isPending}
                    onClick={() => dispatchWithSms.mutate(selected.manifest_id)}
                  >
                    Dispatch + SMS customers
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      )}

      {selectedCluster ? (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSelectedCluster(null)} />
          <div className={erpCardCls + ' relative max-w-md w-full p-5 space-y-4'}>
            <h3 className="font-semibold flex items-center gap-2 text-teal-700">
              <Layers className="w-5 h-5" />
              Cluster sweep summary
            </h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-[#6B7280] text-xs uppercase">Orders</p>
                <p className="text-xl font-bold">{selectedCluster.order_count}</p>
              </div>
              <div>
                <p className="text-[#6B7280] text-xs uppercase">Total value</p>
                <p className="text-xl font-bold">{formatCurrency(selectedCluster.total_value_usd, 'USD')}</p>
              </div>
              <div>
                <p className="text-[#6B7280] text-xs uppercase">Est. weight</p>
                <p className="text-xl font-bold">{selectedCluster.total_weight_kg.toFixed(1)} kg</p>
              </div>
              <div>
                <p className="text-[#6B7280] text-xs uppercase">Cold chain</p>
                <p className="text-xl font-bold">{selectedCluster.requires_cold_chain ? 'Yes ❄' : 'No'}</p>
              </div>
            </div>
            <div className="space-y-2">
              <div>
                <Label>Vehicle</Label>
                <select
                  className="mt-1 w-full rounded-md border border-[#E0E3E6] px-2 py-2 text-sm"
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                >
                  <option value="">Select van…</option>
                  {vehicles.map((v: { id: string; label: string; is_refrigerated: boolean }) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                      {v.is_refrigerated ? ' ❄' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Driver / rep</Label>
                <select
                  className="mt-1 w-full rounded-md border border-[#E0E3E6] px-2 py-2 text-sm"
                  value={driverId}
                  onChange={(e) => setDriverId(e.target.value)}
                >
                  <option value="">Select driver…</option>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name ?? d.email}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Manifest # (optional)</Label>
                <Input
                  className="mt-1"
                  value={manifestNum}
                  onChange={(e) => setManifestNum(e.target.value)}
                  placeholder="MF-CLUSTER-001"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setSelectedCluster(null)}>
                Cancel
              </Button>
              <Button
                className="flex-1 bg-teal-600 hover:bg-teal-700"
                disabled={createClusterManifest.isPending}
                onClick={() => createClusterManifest.mutate(selectedCluster)}
              >
                {createClusterManifest.isPending ? 'Creating…' : 'Generate cluster manifest'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <p className="text-[10px] text-white/40 px-1">
        Green = safe temp · Red = cold-chain alert · Teal pulse = 5+ pending orders within 2km · SMS on dispatch
      </p>
    </div>
  )
}
