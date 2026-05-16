import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, Plus, Users, Upload, PiggyBank, Banknote } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useEmployees } from '../modules/payroll/useEmployees'
import { usePayrollRuns } from '../modules/payroll/usePayrollRuns'
import EmployeesTable from '../modules/payroll/EmployeesTable'
import PayrollRunsTable from '../modules/payroll/PayrollRunsTable'
import RunPayrollModal from '../modules/payroll/RunPayrollModal'
import NewEmployeeModal from '../modules/payroll/NewEmployeeModal'
import ImportEmployeesModal from '../modules/payroll/ImportEmployeesModal'
import LinkEmployeeProfileModal from '../modules/payroll/LinkEmployeeProfileModal'
import EmployeeStaffSavingsPanel from '../modules/payroll/EmployeeStaffSavingsPanel'
import SalaryAdvancesPanel from '../modules/payroll/SalaryAdvancesPanel'
import { canManageEmployeeSavings } from '../modules/payroll/employeeSavingsAccess'
import ConfirmModal from '../components/ui/ConfirmModal'
import Pagination from '../components/ui/Pagination'
import { useAuth } from '../hooks/useAuth'
import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { queryKeys } from '../lib/queryKeys'
import { writeAuditLog } from '../lib/auditLog'
import { cn } from '../lib/utils'
import { auditExportCsv } from '../lib/audit'
import type { Employee } from '../modules/payroll/useEmployees'
import { canManagePayrollStaff } from '../modules/payroll/payrollStaffAccess'
import { useToggleEmployeeActive } from '../modules/payroll/useToggleEmployeeActive'

type Tab = 'staff' | 'savings' | 'advances' | 'runs'
const PAGE_SIZE = 25

export default function PayrollPage() {
  const [tab, setTab]               = useState<Tab>('staff')
  const [showRun, setShowRun]       = useState(false)
  const [showEmp, setShowEmp]       = useState(false)
  const [showImportEmp, setShowImportEmp] = useState(false)
  const [editEmp, setEditEmp]       = useState<Employee | null>(null)
  const [linkEmp, setLinkEmp]       = useState<Employee | null>(null)
  const [deletingEmp, setDeletingEmp] = useState<Employee | null>(null)
  const [deactivateTarget, setDeactivateTarget] = useState<Employee | null>(null)
  const [empPage, setEmpPage]       = useState(0)
  const [runsPage, setRunsPage]     = useState(0)
  const { can, user, effectiveRole } = useAuth()
  const showSavingsTab = canManageEmployeeSavings(effectiveRole)
  const { data: empResult, isLoading: loadEmp }   = useEmployees({ page: empPage, pageSize: PAGE_SIZE })
  const { data: runsResult, isLoading: loadRuns } = usePayrollRuns({ page: runsPage, pageSize: PAGE_SIZE })
  const employees  = empResult?.data ?? []
  const empTotal   = empResult?.total ?? 0
  const runs       = runsResult?.data ?? []
  const runsTotal  = runsResult?.total ?? 0
  const canManageStaff = canManagePayrollStaff(effectiveRole)
  const canRunPayroll = canManageStaff
  const canRecordAdvances = can('accounting_assistant')
  const toggleActive = useToggleEmployeeActive()

  const showHrHubLink =
    effectiveRole === 'hr_admin' || effectiveRole === 'admin' || effectiveRole === 'ceo'

  const deleteEmpMutation = useMutation({
    mutationFn: async (emp: Employee) => {
      const { data, error } = await supabase.from('employees').update({ deleted_at: new Date().toISOString(), deleted_by: user?.id }).eq('id', emp.id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Delete was blocked — you may not have permission.')
      await writeAuditLog('employees', emp.id, 'DELETE', emp as unknown as Record<string, unknown>, null, user?.id ?? null)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all() })
      queryClient.invalidateQueries({ queryKey: queryKeys.hr.all() })
      queryClient.invalidateQueries({ queryKey: ['payroll', 'linkage_status'] })
      setDeletingEmp(null)
      toast.success('Employee removed.')
    },
  })

  function handleToggleActive(emp: Employee) {
    if (emp.is_active) {
      setDeactivateTarget(emp)
      return
    }
    toggleActive.mutate({ id: emp.id, is_active: true })
  }

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Payroll</h1>
            {showHrHubLink ? (
              <Link
                to="/hr"
                className="text-sm font-medium text-primary hover:underline"
              >
                HR workspace overview →
              </Link>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Rosters, runs, payslips, savings, advances — tied to HR for profile linkage (
            <code className="text-[10px]">employees.profile_id</code>) and app access.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          {tab === 'runs' && canManageStaff && (
            <Button variant="outline" size="sm" disabled={!runs.length}
              onClick={() => auditExportCsv({
                filename: 'payroll-runs.csv',
                tableName: 'payroll_runs',
                module: 'HR',
                resourceLabel: 'Payroll runs export',
                recordIds: runs.map((r) => r.id),
                headers: ['Month', 'Status', 'Total USD', 'Total SSP', 'Created At'],
                rows: runs.map((r) => [r.month_label, r.status, r.total_amount_usd, r.total_amount_ssp, r.created_at?.slice(0, 10) ?? '']),
              })}>
              <Download className="w-4 h-4 mr-1.5" />Export CSV
            </Button>
          )}
          {canManageStaff && tab === 'staff' && (
            <>
              <Button variant="outline" size="sm" onClick={() => setShowImportEmp(true)}>
                <Upload className="w-4 h-4 mr-1.5" />Import staff
              </Button>
              <Button variant="outline" size="sm" onClick={() => setShowEmp(true)}>
                <Users className="w-4 h-4 mr-1.5" />Add Employee
              </Button>
            </>
          )}
          {canRunPayroll && tab === 'runs' && (
            <Button size="sm" onClick={() => setShowRun(true)}>
              <Plus className="w-4 h-4 mr-1.5" />Run Payroll
            </Button>
          )}
        </div>
      </div>

      <div className="flex border-b border-border mb-6 gap-0 flex-wrap">
        <button type="button" onClick={() => setTab('staff')}
          className={cn('px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
            tab === 'staff' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
          Staff
        </button>
        {showSavingsTab && (
          <button type="button" onClick={() => setTab('savings')}
            className={cn('inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
              tab === 'savings' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            <PiggyBank className="w-4 h-4" />
            Staff savings
          </button>
        )}
        {canRecordAdvances && (
          <button type="button" onClick={() => setTab('advances')}
            className={cn('inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
              tab === 'advances' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            <Banknote className="w-4 h-4" />
            Salary advances
          </button>
        )}
        <button type="button" onClick={() => setTab('runs')}
          className={cn('px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors',
            tab === 'runs' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
          Payroll Runs
        </button>
      </div>

      {tab === 'staff' && (
        <>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <EmployeesTable
              rows={employees}
              isLoading={loadEmp}
              onEdit={canManageStaff ? (e) => setEditEmp(e) : undefined}
              onDelete={canManageStaff ? (e) => setDeletingEmp(e) : undefined}
              onLinkLogin={canManageStaff ? (e) => setLinkEmp(e) : undefined}
              onToggleActive={canManageStaff ? handleToggleActive : undefined}
              togglingId={toggleActive.isPending ? toggleActive.variables?.id ?? null : null}
            />
          </div>
          <Pagination page={empPage} pageSize={PAGE_SIZE} total={empTotal} onChange={setEmpPage} />
        </>
      )}
      {tab === 'savings' && showSavingsTab && <EmployeeStaffSavingsPanel />}
      {tab === 'advances' && canRecordAdvances && <SalaryAdvancesPanel />}
      {tab === 'runs' && (
        <>
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <PayrollRunsTable rows={runs} isLoading={loadRuns} />
          </div>
          <Pagination page={runsPage} pageSize={PAGE_SIZE} total={runsTotal} onChange={setRunsPage} />
        </>
      )}

      {deactivateTarget && (
        <ConfirmModal
          title="Deactivate employee"
          confirmLabel="Deactivate"
          variant="danger"
          isPending={toggleActive.isPending}
          error={toggleActive.error?.message}
          onConfirm={() => {
            toggleActive.mutate(
              { id: deactivateTarget.id, is_active: false },
              { onSettled: () => setDeactivateTarget(null) },
            )
          }}
          onCancel={() => setDeactivateTarget(null)}
        >
          Deactivate <strong>{deactivateTarget.full_name}</strong>? Their linked login (if any) will be
          suspended immediately and lose CRM and accounting module access.
        </ConfirmModal>
      )}

      {deletingEmp && (
        <ConfirmModal title="Delete Employee" confirmLabel="Delete" variant="danger"
          isPending={deleteEmpMutation.isPending} error={deleteEmpMutation.error?.message}
          onConfirm={() => deleteEmpMutation.mutate(deletingEmp)} onCancel={() => setDeletingEmp(null)}>
          Delete employee <strong>{deletingEmp.full_name}</strong>? This is logged and recoverable from the Audit Log.
        </ConfirmModal>
      )}
      {showRun && <RunPayrollModal onClose={() => setShowRun(false)} />}
      {showImportEmp && <ImportEmployeesModal onClose={() => setShowImportEmp(false)} />}
      {showEmp && (
        <NewEmployeeModal
          onClose={() => setShowEmp(false)}
          onOpenImport={() => {
            setShowEmp(false)
            setShowImportEmp(true)
          }}
        />
      )}
      {editEmp && <NewEmployeeModal initialData={editEmp} onClose={() => setEditEmp(null)} />}
      {linkEmp && <LinkEmployeeProfileModal employee={linkEmp} onClose={() => setLinkEmp(null)} />}
    </div>
  )
}
