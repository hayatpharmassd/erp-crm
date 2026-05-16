import { lazy, Suspense } from 'react'
import { useAuth } from '../hooks/useAuth'
import WMDashboard from './dashboard/WMDashboard'
import OMDashboard from './dashboard/OMDashboard'
import AADashboard from './dashboard/AADashboard'
import AccountantDashboard from './dashboard/AccountantDashboard'
import AdminDashboard from './dashboard/AdminDashboard'
import CashierDashboard from './dashboard/CashierDashboard'
import POSDashboard from './dashboard/POSDashboard'
import SalesRepDashboard from './dashboard/SalesRepDashboard'
import MarketingRepDashboard from './dashboard/MarketingRepDashboard'
import StoreManagerDashboard from './dashboard/StoreManagerDashboard'
import type { AppRole } from '../types'
import { canSeeOwnCollectionsOnly } from '@/modules/wholesale/roleCapabilities'
import WholesaleOverviewPanel from '@/modules/wholesale/WholesaleOverviewPanel'

const HrWorkspacePage = lazy(() => import('./hr/HrWorkspacePage'))

function getRoleDashboard(role: AppRole | null) {
  switch (role) {
    case 'wholesale_manager':
      return <WMDashboard />
    case 'operations_manager':
      return <OMDashboard />
    case 'accounting_assistant':
      return <AADashboard />
    case 'accountant':
    case 'auditor':
      return <AccountantDashboard />
    case 'cashier':
      return <CashierDashboard />
    case 'pos_attendant':
      return <POSDashboard />
    case 'store_manager':
      return <StoreManagerDashboard />
    case 'sales_representative':
      return <SalesRepDashboard />
    case 'marketing_representative':
      return <MarketingRepDashboard />
    case 'hr_admin':
      return (
        <Suspense fallback={null}>
          <HrWorkspacePage />
        </Suspense>
      )
    case 'ceo':
      return <AdminDashboard hideUserManagement />
    case 'admin':
      return <AdminDashboard />
    default:
      return (
        <div className="flex h-64 flex-col items-center justify-center text-center">
          <p className="text-muted-foreground font-medium">No dashboard configured for your role.</p>
          <p className="text-sm text-muted-foreground/70 mt-1">Contact your administrator.</p>
        </div>
      )
  }
}

function DashboardWithRepScope({ role }: { role: AppRole | null }) {
  const { user } = useAuth()
  if (canSeeOwnCollectionsOnly(role)) {
    return (
      <div className="space-y-6">
        <WholesaleOverviewPanel title="My collections & targets" repProfileId={user?.id ?? null} />
        {getRoleDashboard(role)}
      </div>
    )
  }
  return getRoleDashboard(role)
}

export default function DashboardPage() {
  const { effectiveRole } = useAuth()
  return <DashboardWithRepScope role={effectiveRole} />
}
