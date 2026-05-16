import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Award, Coins, CreditCard, ShoppingBag } from 'lucide-react'
import Spinner from '@/components/ui/Spinner'
import { Button } from '@/components/ui/button'
import { wholesaleDb } from '@/lib/wholesaleDb'
import { queryKeys } from '@/lib/queryKeys'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { formatCurrency } from '@/lib/utils'

export default function CustomerPortalDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.portal.dashboard(),
    queryFn: async () => {
      const { data: row, error } = await wholesaleDb.rpc('get_customer_portal_dashboard')
      if (error) throw error
      return row as {
        customer_name: string
        loyalty_level: string
        med_points: number
        outstanding_balance: number
        pending_requisitions: number
        tracking_slug: string | null
      }
    },
  })

  if (isLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner size="md" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="text-white">
        <p className="text-sm text-white/70">Welcome back</p>
        <h1 className="text-2xl font-bold">{data?.customer_name}</h1>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>
            <Award className="w-4 h-4 inline mr-1" />
            Loyalty level
          </p>
          <p className="text-2xl font-bold mt-2">{data?.loyalty_level ?? 'Standard'}</p>
        </div>
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>
            <Coins className="w-4 h-4 inline mr-1" />
            Med-Points
          </p>
          <p className="text-2xl font-bold mt-2 text-[#31C48D]">
            {Number(data?.med_points ?? 0).toLocaleString()}
          </p>
        </div>
        <div className={erpCardCls}>
          <p className={erpMetricLabelCls}>
            <CreditCard className="w-4 h-4 inline mr-1" />
            Outstanding balance
          </p>
          <p className="text-2xl font-bold mt-2">{formatCurrency(data?.outstanding_balance ?? 0, 'USD')}</p>
        </div>
      </div>

      <div className={erpCardCls + ' flex flex-wrap items-center justify-between gap-4'}>
        <div>
          <p className="font-semibold flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#31C48D]" />
            Direct order
          </p>
          <p className="text-sm text-[#6B7280] mt-1">
            Build a requisition — it queues as a pending order at your cashier ({data?.pending_requisitions ?? 0}{' '}
            open).
          </p>
        </div>
        <Button asChild>
          <Link to="/portal/order">Start requisition</Link>
        </Button>
      </div>

      {data?.tracking_slug ? (
        <p className="text-xs text-[#6B7280]">
          Delivery tracking link:{' '}
          <Link to={`/portal/track/${data.tracking_slug}`} className="text-[#31C48D] hover:underline">
            /portal/track/{data.tracking_slug}
          </Link>
        </p>
      ) : null}
    </div>
  )
}
