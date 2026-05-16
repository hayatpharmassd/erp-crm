import { Link2, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import EmptyState from '@/components/ui/EmptyState'
import Spinner from '@/components/ui/Spinner'
import { formatCurrency } from '@/lib/utils'
import type { Employee } from './useEmployees'

interface Props {
  rows: Employee[]
  isLoading: boolean
  onEdit?: (row: Employee) => void
  onDelete?: (row: Employee) => void
  onLinkLogin?: (row: Employee) => void
  onToggleActive?: (row: Employee) => void
  togglingId?: string | null
}

function StatusControl({
  employee,
  onToggle,
  toggling,
}: {
  employee: Employee
  onToggle?: (row: Employee) => void
  toggling: boolean
}) {
  if (!onToggle) {
    return (
      <span className="text-xs text-muted-foreground">
        {employee.is_active ? 'Active' : 'Inactive'}
      </span>
    )
  }
  return (
    <div className="flex items-center gap-2" onClick={(ev) => ev.stopPropagation()}>
      <Switch
        checked={employee.is_active}
        disabled={toggling}
        onCheckedChange={() => onToggle(employee)}
        aria-label={employee.is_active ? 'Deactivate employee' : 'Activate employee'}
      />
      <span className="text-xs text-muted-foreground w-14">
        {employee.is_active ? 'Active' : 'Inactive'}
      </span>
    </div>
  )
}

export default function EmployeesTable({
  rows,
  isLoading,
  onEdit,
  onDelete,
  onLinkLogin,
  onToggleActive,
  togglingId,
}: Props) {
  if (isLoading) return <div className="flex justify-center py-10"><Spinner size="md" /></div>
  if (!rows.length) return <EmptyState message="No employees yet." />

  return (
    <>
      <div className="sm:hidden space-y-2">
        {rows.map((e) => (
          <div key={e.id} className="rounded-lg border border-border bg-card p-3 text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium">{e.full_name}</span>
              <StatusControl employee={e} onToggle={onToggleActive} toggling={togglingId === e.id} />
            </div>
            <div className="text-xs text-muted-foreground mb-1">
              {e.position ?? '—'}{e.department ? ` · ${e.department}` : ''}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono tabular-nums">
                {e.currency === 'USD' ? formatCurrency(e.salary_usd, 'USD') : formatCurrency(e.salary_ssp, 'SSP')}
              </span>
              <div className="flex gap-1">
                {onLinkLogin && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => onLinkLogin(e)}
                    title="Link app user"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </Button>
                )}
                {onEdit && (
                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onEdit(e)} title="Edit">
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                )}
                {onDelete && (
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => onDelete(e)} title="Delete">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="hidden sm:block overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Position</TableHead>
              <TableHead>Department</TableHead>
              <TableHead className="text-right">Salary</TableHead>
              <TableHead>Currency</TableHead>
              <TableHead>Active</TableHead>
              {(onEdit || onDelete || onLinkLogin) && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((e) => (
              <TableRow key={e.id} className={!e.is_active ? 'opacity-60' : undefined}>
                <TableCell className="font-medium">{e.full_name}</TableCell>
                <TableCell className="text-muted-foreground">{e.position ?? '—'}</TableCell>
                <TableCell className="text-muted-foreground">{e.department ?? '—'}</TableCell>
                <TableCell className="text-right font-mono tabular-nums">
                  {e.currency === 'USD' ? formatCurrency(e.salary_usd, 'USD') : formatCurrency(e.salary_ssp, 'SSP')}
                </TableCell>
                <TableCell className="text-muted-foreground">{e.currency}</TableCell>
                <TableCell>
                  <StatusControl employee={e} onToggle={onToggleActive} toggling={togglingId === e.id} />
                </TableCell>
                {(onEdit || onDelete || onLinkLogin) && (
                  <TableCell>
                    <div className="flex items-center gap-1">
                      {onLinkLogin && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => onLinkLogin(e)}
                          title="Link app user"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {onEdit && (
                        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onEdit(e)} title="Edit">
                          <Pencil className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {onDelete && (
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => onDelete(e)} title="Delete">
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
