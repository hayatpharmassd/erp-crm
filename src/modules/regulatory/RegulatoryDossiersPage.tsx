import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Clock, FolderOpen, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import Spinner from '@/components/ui/Spinner'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { CTD_MODULE_LABELS, type SdraRegistration } from '@/lib/regulatoryTypes'
import { cn } from '@/lib/utils'
import { uploadRegulatoryDocument } from './regulatoryStorage'

type DossierRow = {
  dossier_id: string
  dossier_code: string
  product_id: string
  brand_name: string
  generic_name: string | null
  regulatory_status: string
  dossier_status: string
  submission_started_at: string | null
  days_since_application: number | null
  manufacturer_name: string | null
  ctd_module_counts: Record<string, number> | null
}

export default function RegulatoryDossiersPage() {
  const qc = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [selectedDossier, setSelectedDossier] = useState<string | null>(null)
  const [productId, setProductId] = useState('')
  const [manufacturerName, setManufacturerName] = useState('')
  const [localAgent, setLocalAgent] = useState('')
  const [submissionDate, setSubmissionDate] = useState('')
  const [sdraJson, setSdraJson] = useState('[]')
  const [uploadModule, setUploadModule] = useState('3')
  const [uploadTitle, setUploadTitle] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.regulatory.dossiers(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_regulatory_dossier_dashboard')
      if (error) throw error
      return row as { dossiers: DossierRow[] }
    },
  })

  const { data: products = [] } = useQuery({
    queryKey: queryKeys.regulatory.productsPicker(),
    queryFn: async (): Promise<
      Array<{ id: string; brand_name: string; generic_name: string | null; regulatory_status: string }>
    > => {
      const { data: rows, error } = await wholesaleDb
        .from('products')
        .select('id, brand_name, generic_name, regulatory_status')
        .is('deleted_at', null)
        .eq('is_active', true)
        .order('brand_name')
        .limit(300)
      if (error) throw error
      return (rows ?? []) as Array<{
        id: string
        brand_name: string
        generic_name: string | null
        regulatory_status: string
      }>
    },
  })

  const saveNotification = useMutation({
    mutationFn: async () => {
      let sdra: SdraRegistration[] = []
      try {
        sdra = JSON.parse(sdraJson) as SdraRegistration[]
      } catch {
        throw new Error('SDRA registrations must be valid JSON array')
      }
      const { data: res, error } = await wholesaleDb.rpc('upsert_regulatory_product_notification', {
        p_payload: {
          product_id: productId,
          manufacturer_name: manufacturerName,
          local_agent_name: localAgent,
          submission_started_at: submissionDate || null,
          sdra_registrations: sdra,
          regulatory_status: 'notification_pending',
        },
      })
      if (error) throw error
      return res
    },
    onSuccess: () => {
      toast.success('Product notification saved')
      setShowForm(false)
      void qc.invalidateQueries({ queryKey: queryKeys.regulatory.dossiers() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  })

  const uploadDoc = useMutation({
    mutationFn: async () => {
      if (!selectedDossier || !uploadFile || !uploadTitle.trim()) {
        throw new Error('Select dossier, title, and file')
      }
      const path = `ctd/${selectedDossier}/m${uploadModule}/${Date.now()}-${uploadFile.name}`
      const { storagePath } = await uploadRegulatoryDocument(path, uploadFile)
      const { error } = await wholesaleDb.rpc('upsert_regulatory_ctd_document', {
        p_payload: {
          dossier_id: selectedDossier,
          ctd_module: Number(uploadModule),
          document_title: uploadTitle.trim(),
          storage_path: storagePath,
        },
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('CTD document uploaded')
      setUploadFile(null)
      setUploadTitle('')
      void qc.invalidateQueries({ queryKey: queryKeys.regulatory.dossiers() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Upload failed'),
  })

  const dossiers = data?.dossiers ?? []

  return (
    <div className="max-w-6xl mx-auto space-y-4 p-1">
      <header className={cn(erpCardCls, 'p-5 flex flex-wrap justify-between gap-3')}>
        <div>
          <h1 className="text-xl font-semibold flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-[#31C48D]" />
            Notification & CTD vault
          </h1>
          <p className="text-sm text-[#6B7280] mt-1">
            CTD modules 1–5, product notifications, and submission timelines (18-month silence tracker).
          </p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <Plus className="w-4 h-4 mr-1" />
          Product notification
        </Button>
      </header>

      {showForm ? (
        <div className={erpCardCls + ' p-4 grid sm:grid-cols-2 gap-4'}>
          <div>
            <Label>Product (SKU)</Label>
            <select
              className="mt-1 w-full rounded-md border border-[#E0E3E6] px-2 py-2 text-sm"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
            >
              <option value="">Select…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.brand_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Submission started</Label>
            <Input type="date" className="mt-1" value={submissionDate} onChange={(e) => setSubmissionDate(e.target.value)} />
          </div>
          <div>
            <Label>Manufacturer</Label>
            <Input className="mt-1" value={manufacturerName} onChange={(e) => setManufacturerName(e.target.value)} />
          </div>
          <div>
            <Label>Local agent</Label>
            <Input className="mt-1" value={localAgent} onChange={(e) => setLocalAgent(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Label>SDRA registrations (JSON array)</Label>
            <textarea
              className="mt-1 w-full rounded-md border border-[#E0E3E6] px-2 py-2 text-sm font-mono min-h-[80px]"
              value={sdraJson}
              onChange={(e) => setSdraJson(e.target.value)}
              placeholder='[{"country":"Kenya","status":"registered"}]'
            />
          </div>
          <div className="sm:col-span-2">
            <Button onClick={() => saveNotification.mutate()} disabled={!productId || saveNotification.isPending}>
              Save notification
            </Button>
          </div>
        </div>
      ) : null}

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <div className="space-y-3">
          {dossiers.map((d) => {
            const days = d.days_since_application ?? 0
            const silentAlert = days >= 180 && d.dossier_status !== 'authorized'
            return (
              <div
                key={d.dossier_id}
                className={cn(
                  erpCardCls,
                  'p-4',
                  silentAlert && 'border-amber-400 bg-amber-50/40',
                )}
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="font-semibold">{d.brand_name}</p>
                    <p className="text-xs text-[#6B7280]">
                      {d.dossier_code} · {d.generic_name ?? '—'}
                    </p>
                  </div>
                  <RegulatoryStatusBadge status={d.regulatory_status} />
                </div>
                <div className="mt-3 flex flex-wrap gap-4 text-sm">
                  <span className={cn('flex items-center gap-1', silentAlert && 'text-amber-800 font-semibold')}>
                    <Clock className="w-4 h-4" />
                    {d.submission_started_at
                      ? `${days} days since application`
                      : 'No submission date'}
                    {silentAlert ? ' — review DFCA silence' : ''}
                  </span>
                  {d.manufacturer_name ? (
                    <span className="text-[#6B7280]">Mfr: {d.manufacturer_name}</span>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5].map((m) => (
                    <span
                      key={m}
                      className="text-[10px] px-2 py-0.5 rounded bg-[#F7F9FB] border border-[#E0E3E6]"
                    >
                      M{m}: {d.ctd_module_counts?.[String(m)] ?? 0}
                    </span>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() => setSelectedDossier(d.dossier_id)}
                >
                  Upload CTD document
                </Button>
              </div>
            )
          })}
        </div>
      )}

      {selectedDossier ? (
        <div className={erpCardCls + ' p-4 space-y-3'}>
          <p className={erpMetricLabelCls}>CTD upload — {CTD_MODULE_LABELS[Number(uploadModule)]}</p>
          <select
            className="w-full rounded-md border px-2 py-2 text-sm"
            value={uploadModule}
            onChange={(e) => setUploadModule(e.target.value)}
          >
            {Object.entries(CTD_MODULE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <Input placeholder="Document title" value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} />
          <Input type="file" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setSelectedDossier(null)}>
              Cancel
            </Button>
            <Button onClick={() => uploadDoc.mutate()} disabled={uploadDoc.isPending}>
              Upload to vault
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
