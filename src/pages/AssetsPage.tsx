import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAssets } from '../modules/assets/useAssets'
import AssetsTable from '../modules/assets/AssetsTable'
import NewAssetModal from '../modules/assets/NewAssetModal'
import ConfirmModal from '../components/ui/ConfirmModal'
import StatCard from '../components/ui/StatCard'
import Pagination from '../components/ui/Pagination'
import { useAuth } from '../hooks/useAuth'
import { useForexStore } from '../store/useForexStore'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { writeAuditLog } from '../lib/auditLog'
import { formatUSD } from '../lib/utils'
import type { Asset } from '../modules/assets/useAssets'

const PAGE_SIZE = 25

export default function AssetsPage() {
  const [showModal, setShowModal]     = useState(false)
  const [editRow, setEditRow]         = useState<Asset | null>(null)
  const [deletingRow, setDeletingRow] = useState<Asset | null>(null)
  const [page, setPage]               = useState(0)
  const { can, role, user }           = useAuth()
  const isAdmin   = role === 'admin'
  const forexRate = useForexStore((s) => s.forexRate)

  const deleteMutation = useMutation({
    mutationFn: async (asset: Asset) => {
      const { data, error } = await supabase.from('assets').update({ deleted_at: new Date().toISOString(), deleted_by: user?.id }).eq('id', asset.id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
      await writeAuditLog('assets', asset.id, 'DELETE', asset as unknown as Record<string, unknown>, null, user?.id ?? null)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.assets.all() })
      setDeletingRow(null)
      toast.success('Asset removed.')
    },
  })

  const { data: result, isLoading } = useAssets({ page, pageSize: PAGE_SIZE })
  const rows  = result?.data ?? []
  const total = result?.total ?? 0

  const totalBookValue = rows.filter((a) => a.is_active).reduce((sum, a) => {
    const usd = a.currency === 'USD' ? a.current_value : (forexRate ? a.current_value / forexRate : 0)
    return sum + usd
  }, 0)

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Assets</h1>
        {can('operations_manager') && (
          <Button size="sm" onClick={() => setShowModal(true)}>
            <Plus className="w-4 h-4 mr-1.5" />New Asset
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <StatCard label="Total Book Value (USD equiv.)" value={formatUSD(totalBookValue)}
          sub={forexRate ? undefined : 'Set forex rate for SSP conversion'} />
        <StatCard label="Active Assets" value={String(rows.filter((a) => a.is_active).length)} />
        <StatCard label="Total Assets" value={String(total)} />
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <AssetsTable
          rows={rows}
          isLoading={isLoading}
          onEdit={can('operations_manager') ? (r) => setEditRow(r) : undefined}
          onDelete={isAdmin ? (r) => setDeletingRow(r) : undefined}
        />
      </div>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      {deletingRow && (
        <ConfirmModal title="Delete Asset" confirmLabel="Delete" variant="danger"
          isPending={deleteMutation.isPending} error={deleteMutation.error?.message}
          onConfirm={() => deleteMutation.mutate(deletingRow)} onCancel={() => setDeletingRow(null)}>
          Delete asset <strong>{deletingRow.name}</strong>? This is logged and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {showModal && <NewAssetModal onClose={() => setShowModal(false)} />}
      {editRow   && <NewAssetModal initialData={editRow} onClose={() => setEditRow(null)} />}
    </div>
  )
}
