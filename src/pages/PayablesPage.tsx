import { useState, useEffect } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePayables } from '../modules/payables/usePayables'
import PayablesTable from '../modules/payables/PayablesTable'
import NewPayableModal from '../modules/payables/NewPayableModal'
import RecordPaymentModal from '../modules/payables/RecordPaymentModal'
import ConfirmModal from '../components/ui/ConfirmModal'
import Pagination from '../components/ui/Pagination'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { writeAuditLog } from '../lib/auditLog'
import { auditExportCsv } from '../lib/audit'
import type { Payable } from '../modules/payables/usePayables'

const PAGE_SIZE = 25

export default function PayablesPage() {
  const [showModal, setShowModal]     = useState(false)
  const [editRow, setEditRow]         = useState<Payable | null>(null)
  const [paymentRow, setPaymentRow]   = useState<Payable | null>(null)
  const [deletingRow, setDeletingRow] = useState<Payable | null>(null)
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
    mutationFn: async (row: Payable) => {
      const { data, error } = await supabase.from('payables').update({ deleted_at: new Date().toISOString(), deleted_by: user?.id }).eq('id', row.id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
      await writeAuditLog('payables', row.id, 'DELETE', row as unknown as Record<string, unknown>, null, user?.id ?? null)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.payables.all() })
      setDeletingRow(null)
      toast.success('Payable removed.')
    },
  })

  const { data: result, isLoading } = usePayables({ page, pageSize: PAGE_SIZE, search })
  const rows  = result?.data ?? []
  const total = result?.total ?? 0

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Payables</h1>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!rows.length}
            onClick={() => auditExportCsv({
              filename: 'payables.csv',
              tableName: 'payables',
              module: 'FIN',
              resourceLabel: 'Payables export',
              recordIds: rows.map((r) => r.id),
              headers: ['Date', 'Vendor', 'Description', 'Amount USD', 'Amount SSP', 'Outstanding USD', 'Status', 'Due Date'],
              rows: rows.map((r) => [r.date ?? '', r.vendor_name, r.description ?? '', r.amount_usd, r.amount_ssp, r.outstanding_usd, r.status, r.due_date ?? '']),
            })}>
            <Download className="w-4 h-4 mr-1.5" />Export CSV
          </Button>
          {can('accounting_assistant') && (
            <Button size="sm" onClick={() => setShowModal(true)}>
              <Plus className="w-4 h-4 mr-1.5" />New Payable
            </Button>
          )}
        </div>
      </div>

      <div className="mb-4">
        <Input type="search" placeholder="Search vendor or description…" value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)} className="w-full sm:w-72" />
      </div>

      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <PayablesTable
          rows={rows}
          isLoading={isLoading}
          onEdit={can('accounting_assistant') ? (r) => setEditRow(r) : undefined}
          onPayment={can('accounting_assistant') ? (r) => setPaymentRow(r) : undefined}
          onDelete={isAdmin ? (r) => setDeletingRow(r) : undefined}
        />
      </div>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      {deletingRow && (
        <ConfirmModal title="Delete Payable" confirmLabel="Delete" variant="danger"
          isPending={deleteMutation.isPending} error={deleteMutation.error?.message}
          onConfirm={() => deleteMutation.mutate(deletingRow)} onCancel={() => setDeletingRow(null)}>
          Delete payable to <strong>{deletingRow.vendor_name}</strong>? This is logged and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {showModal   && <NewPayableModal onClose={() => setShowModal(false)} />}
      {editRow     && <NewPayableModal initialData={editRow} onClose={() => setEditRow(null)} />}
      {paymentRow  && <RecordPaymentModal row={paymentRow} onClose={() => setPaymentRow(null)} />}
    </div>
  )
}
