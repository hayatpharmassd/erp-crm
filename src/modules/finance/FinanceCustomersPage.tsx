import { useState } from 'react'
import { Users } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { Button } from '@/components/ui/button'
import { useCustomers } from '@/modules/invoices/useCustomers'
import CustomerStatementModal from '@/modules/invoices/CustomerStatementModal'
import ProvisionPortalAccessButton from '@/modules/finance/ProvisionPortalAccessButton'
import { erpCardCls } from '@/lib/erpTheme'
import { formatUSD } from '@/lib/utils'
import type { CustomerOutstanding } from '@/types'

export default function FinanceCustomersPage() {
  const { data: customers = [], isLoading } = useCustomers()
  const [selected, setSelected] = useState<CustomerOutstanding | null>(null)
  const [detail, setDetail] = useState<CustomerOutstanding | null>(null)

  return (
    <div className="max-w-5xl mx-auto space-y-4 p-1">
      <header className={erpCardCls + ' p-5'}>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Users className="w-5 h-5 text-[#31C48D]" />
          Finance — customers
        </h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Customer accounts, statements, and B2B portal onboarding.
        </p>
      </header>

      {isLoading ? (
        <div className="flex justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : (
        <div className={erpCardCls + ' overflow-hidden'}>
          <table className="w-full text-sm">
            <thead className="bg-[#F7F9FB] border-b border-[#E0E3E6]">
              <tr>
                <th className="text-left px-4 py-2 font-medium">Customer</th>
                <th className="text-right px-4 py-2 font-medium">Outstanding</th>
                <th className="text-right px-4 py-2 font-medium">Open inv.</th>
                <th className="text-right px-4 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E3E6]">
              {customers.map((c) => (
                <tr key={c.id} className="hover:bg-[#F7F9FB]/80">
                  <td className="px-4 py-3">
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-[#6B7280]">{c.customer_type}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600">
                    {formatUSD(c.total_outstanding)}
                  </td>
                  <td className="px-4 py-3 text-right">{c.open_invoices}</td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setSelected(c)}
                    >
                      Statement
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDetail(c)}
                    >
                      Portal
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected ? (
        <CustomerStatementModal customer={selected} onClose={() => setSelected(null)} />
      ) : null}

      {detail ? (
        <div className="fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDetail(null)} />
          <div className="relative ml-auto w-full max-w-md h-full bg-white dark:bg-gray-900 shadow-2xl p-6 flex flex-col">
            <h2 className="text-lg font-semibold">{detail.name}</h2>
            <p className="text-sm text-muted-foreground mt-1 mb-4">
              {detail.contact_number ?? 'No phone on file'}
            </p>
            <ProvisionPortalAccessButton
              customerId={detail.id}
              customerName={detail.name}
              contactNumber={detail.contact_number}
            />
            <Button variant="ghost" className="mt-auto" onClick={() => setDetail(null)}>
              Close
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
