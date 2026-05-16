import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  AlertTriangle,
  Package,
  Snowflake,
  Truck,
  Route,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import ExportMenu from '@/components/export/ExportMenu'
import SmartBuyPanel from '@/modules/warehouse/SmartBuyPanel'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { supabase } from '@/lib/supabase'
import {
  erpAlertItemCls,
  erpCardCls,
  erpMetricLabelCls,
  ERP_CHROME,
  ERP_POSITIVE,
} from '@/lib/erpTheme'
import { cn } from '@/lib/utils'
import { isColdChainViolation, logisticsViolationMessage } from '@/lib/logisticsErrors'

type DashboardPayload = {
  ready_for_dispatch: Array<{
    id: string
    document_number: string
    customer_name: string
    requires_cold_chain: boolean
    created_at: string
  }>
  active_manifests: Array<{
    id: string
    manifest_number: string
    status: string
    vehicle_label: string
    driver_name: string
    stop_count: number
    delivered_count: number
    is_refrigerated: boolean
  }>
  compliance_alerts: Array<{
    alert_type: string
    vehicle_id?: string
    label: string
    detail: string
  }>
}

export default function LogisticsDashboardPage() {
  const qc = useQueryClient()
  const [selectedReadyId, setSelectedReadyId] = useState<string | null>(null)
  const [assignManifestId, setAssignManifestId] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [newManifestNum, setNewManifestNum] = useState('')
  const [vehicleId, setVehicleId] = useState('')
  const [driverId, setDriverId] = useState('')

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['logistics_dashboard'],
    queryFn: async () => {
      const { data: payload, error } = await wholesaleDb.rpc('get_logistics_dashboard')
      if (error) throw error
      return (payload ?? {}) as DashboardPayload
    },
    refetchInterval: 60_000,
  })

  const { data: vehicles = [] } = useQuery({
    queryKey: ['logistics_vehicles'],
    queryFn: async () => {
      const { data: rows, error } = await wholesaleDb
        .from('fleet_vehicles')
        .select('id, label, is_refrigerated, last_calibration_date')
        .order('label')
      if (error) throw error
      return (rows ?? []) as {
        id: string
        label: string
        is_refrigerated: boolean
        last_calibration_date: string | null
      }[]
    },
  })

  const { data: drivers = [] } = useQuery({
    queryKey: ['logistics_drivers'],
    queryFn: async () => {
      const { data: rows, error } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .eq('status', 'active')
        .in('app_role', [
          'sales_representative',
          'marketing_representative',
          'wholesale_manager',
          'store_manager',
        ])
        .order('full_name')
        .limit(100)
      if (error) throw error
      return rows ?? []
    },
  })

  const createManifest = useMutation({
    mutationFn: async () => {
      if (!vehicleId || !driverId) throw new Error('Vehicle and driver required')
      const { data, error } = await wholesaleDb.rpc('create_dispatch_manifest', {
        p_vehicle_id: vehicleId,
        p_driver_profile_id: driverId,
        p_manifest_number: newManifestNum.trim() || null,
        p_notes: null,
      })
      if (error) throw error
      return data as { manifest_id?: string }
    },
    onSuccess: (r) => {
      toast.success('Manifest created')
      setShowCreate(false)
      if (r?.manifest_id) setAssignManifestId(r.manifest_id)
      void qc.invalidateQueries({ queryKey: ['logistics_dashboard'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Create failed'),
  })

  const assignStop = useMutation({
    mutationFn: async () => {
      if (!selectedReadyId || !assignManifestId) throw new Error('Select packing list and manifest')
      const { error } = await wholesaleDb.rpc('assign_manifest_stop', {
        p_manifest_id: assignManifestId,
        p_sales_document_id: selectedReadyId,
        p_sequence_no: null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Packing list added to manifest')
      setSelectedReadyId(null)
      void qc.invalidateQueries({ queryKey: ['logistics_dashboard'] })
    },
    onError: (e) => {
      if (isColdChainViolation(e)) {
        toast.error(logisticsViolationMessage(e), { duration: 8000 })
      } else {
        toast.error(e instanceof Error ? e.message : 'Assign failed')
      }
    },
  })

  const dispatchTrip = useMutation({
    mutationFn: async ({
      manifestId,
      status,
    }: {
      manifestId: string
      status: string
    }) => {
      if (status === 'draft') {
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
        return { phase: 'dispatched' as const, sms_queued: smsQueued }
      }
      const { error } = await wholesaleDb.rpc('dispatch_manifest_trip', { p_manifest_id: manifestId })
      if (error) throw error
      return { phase: 'in_transit' as const, sms_queued: 0 }
    },
    onSuccess: (r) => {
      if (r.phase === 'dispatched') {
        toast.success(
          `Manifest dispatched — customers nudged${r.sms_queued ? ` (${r.sms_queued} SMS)` : ''}`,
        )
      } else {
        toast.success('Trip in transit — driver can confirm deliveries')
      }
      void qc.invalidateQueries({ queryKey: ['logistics_dashboard'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Dispatch failed'),
  })

  const ready = data?.ready_for_dispatch ?? []
  const active = data?.active_manifests ?? []
  const alerts = data?.compliance_alerts ?? []

  const logisticsExport = () => {
    const rows: (string | number)[][] = [
      ...ready.map((r) => [
        'Ready',
        r.document_number,
        r.customer_name,
        r.requires_cold_chain ? 'Cold' : 'Ambient',
        r.created_at,
      ]),
      ...active.map((m) => [
        'Active',
        m.manifest_number,
        m.vehicle_label,
        m.driver_name,
        `${m.delivered_count}/${m.stop_count}`,
        m.status,
      ]),
    ]
    if (!rows.length) return null
    return {
      title: 'Logistics dispatch snapshot',
      subtitle: 'Ready packing lists and active manifests',
      filenameBase: 'logistics-dispatch',
      headers: ['Bucket', 'Reference', 'Party / vehicle', 'Detail', 'Meta', 'Status'],
      rows,
      audit: {
        tableName: 'dispatch_manifests',
        module: 'ERP' as const,
        resourceLabel: 'Logistics dashboard export',
      },
    }
  }

  return (
    <div
      className="max-w-[1600px] mx-auto space-y-4 text-[#1F2937] p-1"
      style={{ backgroundColor: ERP_CHROME }}
    >
      <header className={cn(erpCardCls, 'p-5 flex flex-wrap items-start justify-between gap-3')}>
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <Route className="w-5 h-5 text-[#31C48D]" />
            Logistics command
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            GDP manifest dispatch — cold-chain vehicles only for refrigerated packing lists.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <ExportMenu disabled={!ready.length && !active.length} getExportData={logisticsExport} />
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Refresh
          </Button>
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="w-4 h-4 mr-1" />
            New manifest
          </Button>
        </div>
      </header>

      {showCreate ? (
        <div className={cn(erpCardCls, 'p-4 grid sm:grid-cols-4 gap-3')}>
          <div>
            <Label>Manifest #</Label>
            <Input
              className="mt-1"
              value={newManifestNum}
              onChange={(e) => setNewManifestNum(e.target.value)}
              placeholder="MF-2026-001"
            />
          </div>
          <div>
            <Label>Vehicle</Label>
            <select
              className="mt-1 w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
              value={vehicleId}
              onChange={(e) => setVehicleId(e.target.value)}
            >
              <option value="">Select…</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                  {v.is_refrigerated ? ' ❄' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Driver</Label>
            <select
              className="mt-1 w-full rounded-md border border-[#E0E3E6] bg-white px-2 py-2 text-sm"
              value={driverId}
              onChange={(e) => setDriverId(e.target.value)}
            >
              <option value="">Select…</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name ?? d.email}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <Button disabled={createManifest.isPending} onClick={() => createManifest.mutate()}>
              Create
            </Button>
          </div>
        </div>
      ) : null}

      <SmartBuyPanel />

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-4 min-h-[28rem]">
          {/* Ready for dispatch */}
          <section className={cn(erpCardCls, 'p-0 overflow-hidden flex flex-col')}>
            <p className="px-4 py-3 text-xs font-semibold uppercase tracking-widest text-[#6B7280] border-b border-[#E0E3E6]">
              Ready for dispatch
            </p>
            <div className="flex-1 overflow-y-auto max-h-[32rem] divide-y divide-[#E0E3E6]">
              {ready.length === 0 ? (
                <p className="p-6 text-sm text-[#6B7280] text-center">No unassigned packing lists.</p>
              ) : (
                ready.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedReadyId(row.id)}
                    className={cn(
                      'w-full text-left px-4 py-3 hover:bg-[#F7F9FB]',
                      selectedReadyId === row.id && 'bg-[#31C48D]/10',
                    )}
                  >
                    <p className="text-sm font-medium flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" />
                      {row.document_number}
                      {row.requires_cold_chain ? (
                        <Snowflake className="w-3.5 h-3.5 text-sky-600" />
                      ) : null}
                    </p>
                    <p className="text-xs text-[#6B7280]">{row.customer_name}</p>
                  </button>
                ))
              )}
            </div>
            {selectedReadyId ? (
              <div className="p-3 border-t border-[#E0E3E6] bg-[#F7F9FB] space-y-2">
                <Label className="text-xs">Assign to manifest</Label>
                <select
                  className="w-full rounded border border-[#E0E3E6] bg-white px-2 py-1.5 text-sm"
                  value={assignManifestId}
                  onChange={(e) => setAssignManifestId(e.target.value)}
                >
                  <option value="">Select manifest…</option>
                  {active.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.manifest_number} ({m.status})
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  className="w-full"
                  disabled={assignStop.isPending || !assignManifestId}
                  onClick={() => assignStop.mutate()}
                >
                  Add stop
                </Button>
              </div>
            ) : null}
          </section>

          {/* Active manifests */}
          <section className={cn(erpCardCls, 'p-0 overflow-hidden flex flex-col')}>
            <p className="px-4 py-3 text-xs font-semibold uppercase tracking-widest text-[#6B7280] border-b border-[#E0E3E6]">
              Active manifests
            </p>
            <div className="flex-1 overflow-y-auto max-h-[32rem] p-3 space-y-3">
              {active.length === 0 ? (
                <p className="text-sm text-[#6B7280] text-center py-6">No active trips.</p>
              ) : (
                active.map((m) => {
                  const pct =
                    m.stop_count > 0 ? Math.round((m.delivered_count / m.stop_count) * 100) : 0
                  return (
                    <div
                      key={m.id}
                      className="rounded-lg border border-[#E0E3E6] p-3 bg-white space-y-2"
                    >
                      <div className="flex justify-between gap-2">
                        <p className="font-medium text-sm">{m.manifest_number}</p>
                        <span className="text-[10px] uppercase text-[#6B7280]">{m.status}</span>
                      </div>
                      <p className="text-xs text-[#6B7280]">
                        <Truck className="w-3 h-3 inline mr-1" />
                        {m.vehicle_label}
                        {m.is_refrigerated ? ' · Cold qualified' : ''} · {m.driver_name}
                      </p>
                      <div className="h-2 rounded-full bg-[#E0E3E6] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: ERP_POSITIVE }}
                        />
                      </div>
                      <p className={erpMetricLabelCls}>
                        {m.delivered_count} / {m.stop_count} stops · {pct}%
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {m.status === 'draft' || m.status === 'dispatched' ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={dispatchTrip.isPending || m.stop_count === 0}
                            onClick={() => dispatchTrip.mutate({ manifestId: m.id, status: m.status })}
                          >
                            {m.status === 'draft' ? 'Dispatch + SMS' : 'Start trip'}
                          </Button>
                        ) : null}
                        <Link to={`/logistics/manifest/${m.id}/driver`}>
                          <Button size="sm" variant="ghost">
                            Driver view
                          </Button>
                        </Link>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </section>

          {/* Compliance alerts */}
          <section className={cn(erpCardCls, 'p-0 overflow-hidden flex flex-col')}>
            <p className="px-4 py-3 text-xs font-semibold uppercase tracking-widest text-[#6B7280] border-b border-[#E0E3E6] flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              Compliance alerts
            </p>
            <div className="flex-1 overflow-y-auto max-h-[32rem] p-3 space-y-2">
              {alerts.length === 0 ? (
                <p className="text-sm text-[#6B7280] text-center py-6">
                  No calibration or fridge-log alerts.
                </p>
              ) : (
                alerts.map((a, i) => (
                  <div
                    key={`${a.alert_type}-${a.label}-${i}`}
                    className={erpAlertItemCls(
                      a.alert_type.includes('expired') ? 'coral' : 'amber',
                    )}
                  >
                    <p className="text-xs font-semibold uppercase tracking-widest text-[#6B7280]">
                      {a.alert_type.replace(/_/g, ' ')}
                    </p>
                    <p className="text-sm font-medium mt-1">{a.label}</p>
                    <p className="text-xs text-[#6B7280] mt-0.5">{a.detail}</p>
                    {a.alert_type.includes('calibration') ? (
                      <Link
                        to="/fleet/admin"
                        className="text-xs text-[#31C48D] mt-2 inline-block hover:underline"
                      >
                        Update fleet registry →
                      </Link>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
