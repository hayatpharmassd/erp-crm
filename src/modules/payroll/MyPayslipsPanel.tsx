import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Spinner from '@/components/ui/Spinner'
import EmptyState from '@/components/ui/EmptyState'
import { formatCurrency, formatDate } from '../../lib/utils'
import { useMyPayslips } from './useMyPayslips'
import PayslipModal from './PayslipModal'
import type { MyPayslipRow } from './useMyPayslips'
import type { PayrollRun } from './usePayrollRuns'

export default function MyPayslipsPanel() {
  const { data: rows = [], isLoading, error } = useMyPayslips()
  const [open, setOpen] = useState<MyPayslipRow | null>(null)

  if (isLoading) {
    return (
      <div className="flex justify-center py-8">
        <Spinner size="md" />
      </div>
    )
  }

  if (error) {
    return (
      <p className="text-sm text-destructive">
        Could not load payslips. Open{' '}
        <Link to="/profile#payroll-linkage" className="underline font-medium text-foreground">
          Profile → Payroll &amp; CRM linkage
        </Link>{' '}
        to run diagnostics, or ask HR to link your login in Payroll.
      </p>
    )
  }

  if (!rows.length) {
    return (
      <EmptyState message="No payslips yet. They appear here after payroll is run for your employee record." />
    )
  }

  return (
    <>
      <p className="text-xs text-muted-foreground mb-3">
        Payslips are matched to your account by linked profile or the same email on your employee record.
      </p>
      <ul className="space-y-2">
        {rows.map(({ item, run }) => {
          const net = item.currency === 'USD' ? item.net_pay_usd : item.net_pay_ssp
          return (
            <li
              key={item.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium">{run.month_label}</p>
                <p className="text-xs text-muted-foreground">
                  Net {formatCurrency(net, item.currency as 'USD' | 'SSP')} · {formatDate(run.created_at)}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0"
                onClick={() => setOpen({ item, run })}
              >
                <Download className="w-3.5 h-3.5 mr-1.5" />
                View / PDF
              </Button>
            </li>
          )
        })}
      </ul>

      {open && (
        <PayslipModal
          item={open.item}
          run={open.run as PayrollRun}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
