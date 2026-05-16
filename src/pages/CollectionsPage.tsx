import { useState } from 'react'
import { Download, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDailyCollections } from '../core/collections/useDailyCollections'
import { useDueCollections } from '../core/collections/useDueCollections'
import DailyCollectionsTable from '../core/collections/DailyCollectionsTable'
import DueCollectionsTable from '../core/collections/DueCollectionsTable'
import NewDailyCollectionModal from '../core/collections/NewDailyCollectionModal'
import NewDueCollectionModal from '../core/collections/NewDueCollectionModal'
import { useDeleteDailyCollection } from '../core/collections/useEditDailyCollection'
import { useDeleteDueCollection } from '../core/collections/useEditDueCollection'
import ConfirmModal from '../components/ui/ConfirmModal'
import Pagination from '../components/ui/Pagination'
import { useAuth } from '../hooks/useAuth'
import { cn } from '../lib/utils'
import { auditExportCsv } from '../lib/audit'
import type { DailyCollection, DueCollection } from '../types'

type Tab = 'daily' | 'due'

interface Props { defaultTab?: Tab }

const PAGE_SIZE = 25

export default function CollectionsPage({ defaultTab = 'daily' }: Props) {
  const [tab, setTab]                 = useState<Tab>(defaultTab)
  const [showDaily, setShowDaily]     = useState(false)
  const [showDue, setShowDue]         = useState(false)
  const [editDaily, setEditDaily]     = useState<DailyCollection | null>(null)
  const [editDue, setEditDue]         = useState<DueCollection | null>(null)
  const [deleteDaily, setDeleteDaily] = useState<DailyCollection | null>(null)
  const [deleteDue, setDeleteDue]     = useState<DueCollection | null>(null)
  const [dailyPage, setDailyPage]     = useState(0)
  const [duePage, setDuePage]         = useState(0)
  const { can, role }                 = useAuth()
  const daily                         = useDailyCollections({ page: dailyPage, pageSize: PAGE_SIZE })
  const due                           = useDueCollections({ page: duePage, pageSize: PAGE_SIZE })
  const canWrite                      = can('accounting_assistant')
  const canEdit                       = role === 'accounting_assistant' || role === 'wholesale_manager' || role === 'accountant' || role === 'admin'

  const deleteDailyMutation = useDeleteDailyCollection()
  const deleteDueMutation   = useDeleteDueCollection()

  const dailyRows  = daily.data?.data ?? []
  const dailyTotal = daily.data?.total ?? 0
  const dueRows    = due.data?.data ?? []
  const dueTotal   = due.data?.total ?? 0

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Collections</h1>
        <div className="flex gap-2">
          {tab === 'daily' && (
            <Button variant="outline" size="sm" disabled={!dailyRows.length}
              onClick={() => auditExportCsv({
                filename: 'daily-collections.csv',
                tableName: 'daily_collections',
                module: 'OPS',
                resourceLabel: 'Daily collections export',
                recordIds: dailyRows.map((r) => r.id),
                headers: ['Date', 'Net Sales USD', 'Submitted USD', 'Submitted SSP', 'Rate Used', 'Status'],
                rows: dailyRows.map((r) => [r.date, r.net_sales_usd, r.submitted_usd, r.submitted_ssp, r.rate_used, r.status]),
              })}>
              <Download className="w-4 h-4 mr-1.5" />Export CSV
            </Button>
          )}
          {tab === 'due' && (
            <Button variant="outline" size="sm" disabled={!dueRows.length}
              onClick={() => auditExportCsv({
                filename: 'due-collections.csv',
                tableName: 'due_collections',
                module: 'OPS',
                resourceLabel: 'Due collections export',
                recordIds: dueRows.map((r) => r.id),
                headers: ['Date', 'Customer', 'Amount USD', 'Amount SSP', 'Outstanding USD', 'Type', 'Status'],
                rows: dueRows.map((r) => [r.date, r.customer_name, r.amount_usd, r.amount_ssp, r.outstanding_usd, r.collection_type ?? '', r.status]),
              })}>
              <Download className="w-4 h-4 mr-1.5" />Export CSV
            </Button>
          )}
          {canWrite && tab === 'daily' && (
            <Button size="sm" onClick={() => setShowDaily(true)}>
              <Plus className="w-4 h-4 mr-1.5" />New Daily Collection
            </Button>
          )}
          {canWrite && tab === 'due' && (
            <Button size="sm" onClick={() => setShowDue(true)}>
              <Plus className="w-4 h-4 mr-1.5" />New Due Collection
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border mb-6 gap-0">
        {(['daily', 'due'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              'px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
              tab === t ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {t === 'daily' ? 'Daily Collections' : 'Due Collections'}
          </button>
        ))}
      </div>

      {tab === 'daily' && (
        <>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <DailyCollectionsTable
              rows={dailyRows}
              isLoading={daily.isLoading}
              onEdit={canEdit ? setEditDaily : undefined}
              onDelete={canEdit ? setDeleteDaily : undefined}
            />
          </div>
          <Pagination page={dailyPage} pageSize={PAGE_SIZE} total={dailyTotal} onChange={setDailyPage} />
        </>
      )}
      {tab === 'due' && (
        <>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <DueCollectionsTable
              rows={dueRows}
              isLoading={due.isLoading}
              onEdit={canEdit ? setEditDue : undefined}
              onDelete={canEdit ? setDeleteDue : undefined}
            />
          </div>
          <Pagination page={duePage} pageSize={PAGE_SIZE} total={dueTotal} onChange={setDuePage} />
        </>
      )}

      {showDaily && <NewDailyCollectionModal onClose={() => setShowDaily(false)} />}
      {showDue   && <NewDueCollectionModal   onClose={() => setShowDue(false)} />}
      {editDaily && <NewDailyCollectionModal initialData={editDaily} onClose={() => setEditDaily(null)} />}
      {editDue   && <NewDueCollectionModal   initialData={editDue}   onClose={() => setEditDue(null)} />}

      {deleteDaily && (
        <ConfirmModal
          title="Delete Daily Collection"
          confirmLabel="Delete"
          variant="danger"
          isPending={deleteDailyMutation.isPending}
          error={deleteDailyMutation.error?.message}
          onConfirm={() => deleteDailyMutation.mutate(deleteDaily, { onSuccess: () => setDeleteDaily(null) })}
          onCancel={() => setDeleteDaily(null)}
        >
          Delete daily collection for <strong>{deleteDaily.date}</strong>? This action is permanent and will be logged.
        </ConfirmModal>
      )}

      {deleteDue && (
        <ConfirmModal
          title="Delete Due Collection"
          confirmLabel="Delete"
          variant="danger"
          isPending={deleteDueMutation.isPending}
          error={deleteDueMutation.error?.message}
          onConfirm={() => deleteDueMutation.mutate(deleteDue, { onSuccess: () => setDeleteDue(null) })}
          onCancel={() => setDeleteDue(null)}
        >
          Delete due collection for <strong>{deleteDue.customer_name}</strong>? This action is permanent and will be logged.
        </ConfirmModal>
      )}
    </div>
  )
}
