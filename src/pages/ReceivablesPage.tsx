import { useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useReceivables } from '../modules/receivables/useReceivables'
import ReceivablesTable from '../modules/receivables/ReceivablesTable'
import NewReceivableModal from '../modules/receivables/NewReceivableModal'
import RecordPaymentModal from '../modules/receivables/RecordPaymentModal'
import ConfirmModal from '../components/ui/ConfirmModal'
import Pagination from '../components/ui/Pagination'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { writeAuditLog } from '../lib/auditLog'
import { auditExportCsv } from '../lib/audit'
import type { Receivable } from '../modules/receivables/useReceivables'

const PAGE_SIZE = 25

export default function ReceivablesPage() {
  const [showModal, setShowModal]     = useState(false)
  const [editRow, setEditRow]         = useState<Receivable | null>(null)
  const [paymentRow, setPaymentRow]   = useState<Receivable | null>(null)
  const [deletingRow, setDeletingRow] = useState<Receivable | null>(null)
  const [page, setPage]               = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch]           = useState('')
  const { can, role, user }           = useAuth()
  const isAdmin = role === 'admin'

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput); setPage(0) }, 300)
    return () => clearTimeout(t)
  }, [searchInput])

  const deleteMutation = useMutation({
    mutationFn: async (row: Receivable) => {
      const { data, error } = await supabase.from('receivables').update({ deleted_at: new Date().toISOString(), deleted_by: user?.id }).eq('id', row.id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
      await writeAuditLog('receivables', row.id, 'DELETE', row as unknown as Record<string, unknown>, null, user?.id ?? null)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.receivables.all() })
      setDeletingRow(null)
      toast.success('Receivable removed.')
    },
  })

  const { data: result, isLoading } = useReceivables({ page, pageSize: PAGE_SIZE, search })
  const rows   = result?.data ?? []
  const total  = result?.total ?? 0
  const overdue = rows.filter((r) => r.status === 'overdue' || r.status === 'pending').length

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Receivables</h1>
          {overdue > 0 && <p className="text-sm text-amber-600 mt-0.5">{overdue} pending / overdue</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!rows.length}
            onClick={() => auditExportCsv({
              filename: 'receivables.csv',
              tableName: 'receivables',
              module: 'FIN',
              resourceLabel: 'Receivables export',
              recordIds: rows.map((r) => r.id),
              headers: ['Date', 'Customer', 'Description', 'Amount USD', 'Amount SSP', 'Outstanding USD', 'Status', 'Due Date'],
              rows: rows.map((r) => [r.date ?? '', r.customer_name, r.description ?? '', r.amount_usd, r.amount_ssp, r.outstanding_usd, r.status, r.due_date ?? '']),
            })}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          {can('accounting_assistant') && (
            <Button size="sm" onClick={() => setShowModal(true)}>
              <Plus className="w-4 h-4 mr-1.5" />New Receivable
            </Button>
          )}
        </div>
      </div>

      <div className="mb-4">
        <Input type="search" placeholder="Search customer or description…" value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)} className="w-full sm:w-72" />
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <ReceivablesTable
          rows={rows}
          isLoading={isLoading}
          onEdit={can('accounting_assistant') ? (r) => setEditRow(r) : undefined}
          onPayment={can('accounting_assistant') ? (r) => setPaymentRow(r) : undefined}
          onDelete={isAdmin ? (r) => setDeletingRow(r) : undefined}
        />
      </div>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      {deletingRow && (
        <ConfirmModal title="Delete Receivable" confirmLabel="Delete" variant="danger"
          isPending={deleteMutation.isPending} error={deleteMutation.error?.message}
          onConfirm={() => deleteMutation.mutate(deletingRow)} onCancel={() => setDeletingRow(null)}>
          Delete receivable from <strong>{deletingRow.customer_name}</strong>? This is logged and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {showModal   && <NewReceivableModal onClose={() => setShowModal(false)} />}
      {editRow     && <NewReceivableModal initialData={editRow} onClose={() => setEditRow(null)} />}
      {paymentRow  && <RecordPaymentModal row={paymentRow} onClose={() => setPaymentRow(null)} />}
    </div>
  )
}
