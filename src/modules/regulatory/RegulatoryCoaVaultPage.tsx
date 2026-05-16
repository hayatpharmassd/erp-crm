import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FileCheck, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import Spinner from '@/components/ui/Spinner'
import RegulatoryStatusBadge from '@/components/regulatory/RegulatoryStatusBadge'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'
import { uploadRegulatoryDocument } from './regulatoryStorage'

type BatchRow = {
  stock_batch_id: string
  batch_number: string
  expiry_date: string | null
  brand_name: string
  generic_name: string | null
  regulatory_status: string
  coa_on_file: boolean
  ma_on_file: boolean
}

export default function RegulatoryCoaVaultPage() {
  const qc = useQueryClient()
  const [activeBatch, setActiveBatch] = useState<string | null>(null)
  const [coaFile, setCoaFile] = useState<File | null>(null)
  const [maFile, setMaFile] = useState<File | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.regulatory.coaVault(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_regulatory_coa_vault')
      if (error) throw error
      return row as { batches: BatchRow[] }
    },
  })

  const saveDocs = useMutation({
    mutationFn: async (batchId: string) => {
      let coaPath: string | undefined
      let maPath: string | undefined
      if (coaFile) {
        const up = await uploadRegulatoryDocument(`coa/${batchId}/${coaFile.name}`, coaFile)
        coaPath = up.storagePath
      }
      if (maFile) {
        const up = await uploadRegulatoryDocument(`ma/${batchId}/${maFile.name}`, maFile)
        maPath = up.storagePath
      }
      const { error } = await wholesaleDb.rpc('upsert_regulatory_batch_documents', {
        p_payload: {
          stock_batch_id: batchId,
          coa_storage_path: coaPath,
          coa_file_name: coaFile?.name,
          coa_verified: Boolean(coaFile),
          ma_storage_path: maPath,
          ma_file_name: maFile?.name,
          ma_verified: Boolean(maFile),
        },
      })
      if (error) throw error
    },
    onSuccess: () => {
      toast.success('Batch compliance documents saved')
      setActiveBatch(null)
      setCoaFile(null)
      setMaFile(null)
      void qc.invalidateQueries({ queryKey: queryKeys.regulatory.coaVault() })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  })

  const batches = data?.batches ?? []

  return (
    <div className="max-w-6xl mx-auto space-y-4 p-1">
      <header className={erpCardCls + ' p-5'}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <FileCheck className="w-5 h-5 text-[#31C48D]" />
          CoA & MA vault
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Every inventory batch must link a Certificate of Analysis and Manufacturer Marketing Authorization.
        </p>
      </header>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <div className={erpCardCls + ' overflow-x-auto'}>
          <table className="w-full text-sm">
            <thead className="bg-[#F7F9FB]">
              <tr>
                <th className="px-3 py-2 text-left">Batch</th>
                <th className="px-3 py-2 text-left">Product</th>
                <th className="px-3 py-2 text-left">Expiry</th>
                <th className="px-3 py-2 text-left">Regulatory</th>
                <th className="px-3 py-2 text-center">CoA</th>
                <th className="px-3 py-2 text-center">MA</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E3E6]">
              {batches.map((b) => (
                <tr key={b.stock_batch_id} className={cn(!b.coa_on_file || !b.ma_on_file ? 'bg-amber-50/30' : '')}>
                  <td className="px-3 py-2 font-mono text-xs">{b.batch_number}</td>
                  <td className="px-3 py-2">{b.brand_name}</td>
                  <td className="px-3 py-2">{b.expiry_date?.slice(0, 10) ?? '—'}</td>
                  <td className="px-3 py-2">
                    <RegulatoryStatusBadge status={b.regulatory_status} />
                  </td>
                  <td className="px-3 py-2 text-center">{b.coa_on_file ? '✓' : '—'}</td>
                  <td className="px-3 py-2 text-center">{b.ma_on_file ? '✓' : '—'}</td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => setActiveBatch(b.stock_batch_id)}>
                      <Upload className="w-3 h-3 mr-1" />
                      Attach
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeBatch ? (
        <div className={erpCardCls + ' p-4 space-y-3'}>
          <p className="font-medium text-sm">Upload for batch {activeBatch.slice(0, 8)}…</p>
          <div>
            <label className="text-xs text-[#6B7280]">Certificate of Analysis</label>
            <Input type="file" className="mt-1" onChange={(e) => setCoaFile(e.target.files?.[0] ?? null)} />
          </div>
          <div>
            <label className="text-xs text-[#6B7280]">Marketing Authorization</label>
            <Input type="file" className="mt-1" onChange={(e) => setMaFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setActiveBatch(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => saveDocs.mutate(activeBatch)}
              disabled={saveDocs.isPending || (!coaFile && !maFile)}
            >
              Save documents
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
