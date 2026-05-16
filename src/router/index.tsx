import { lazy, Suspense } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'
import AppLayout from '../components/layout/AppLayout'
import ProtectedRoute from '../components/auth/ProtectedRoute'
import PortalProtectedRoute from '../components/auth/PortalProtectedRoute'
import ErrorBoundary from '../components/ErrorBoundary'
import { Skeleton } from '@/components/ui/skeleton'

// Eagerly loaded (tiny, needed on first paint)
import LoginPage    from '../pages/auth/LoginPage'
import RegisterPage from '../pages/auth/RegisterPage'
import PendingPage   from '../pages/PendingPage'
import SuspendedPage from '../pages/SuspendedPage'
import NotFoundPage  from '../pages/NotFoundPage'
import DashboardPage from '../pages/DashboardPage'

// Lazy-loaded route chunks
const ForexPage             = lazy(() => import('../pages/ForexPage'))
const CollectionsPage       = lazy(() => import('../pages/CollectionsPage'))
const TransfersPage         = lazy(() => import('../pages/TransfersPage'))
const AccountsPage          = lazy(() => import('../pages/AccountsPage'))
const ReceivablesPage       = lazy(() => import('../pages/ReceivablesPage'))
const PayablesPage          = lazy(() => import('../pages/PayablesPage'))
const ExpensesPage          = lazy(() => import('../pages/ExpensesPage'))
const PayrollPage           = lazy(() => import('../pages/PayrollPage'))
const AssetsPage            = lazy(() => import('../pages/AssetsPage'))
const BalanceSheetPage      = lazy(() => import('../pages/BalanceSheetPage'))
const SettingsPage          = lazy(() => import('../pages/SettingsPage'))
const CashbookPage          = lazy(() => import('../modules/cashbook/CashbookPage'))
const ReconciliationPage    = lazy(() => import('../modules/cashbook/ReconciliationPage'))
const ProfilePage           = lazy(() => import('../pages/ProfilePage'))
const CustodyPage           = lazy(() => import('../core/custody/CustodyPage'))
const SSPExchangePage       = lazy(() => import('../core/custody/SSPExchangePage'))
const DiscrepancyReportPage = lazy(() => import('../pages/DiscrepancyReportPage'))
const TrialBalancePage      = lazy(() => import('../pages/reports/TrialBalancePage'))
const ProfitAndLossPage     = lazy(() => import('../pages/reports/ProfitAndLossPage'))
const CashFlowPage          = lazy(() => import('../pages/reports/CashFlowPage'))
const BankReconciliationPage = lazy(() => import('../pages/reports/BankReconciliationPage'))
const JournalEntriesPage    = lazy(() => import('../pages/reports/JournalEntriesPage'))
const ChartOfAccountsPage   = lazy(() => import('../pages/settings/ChartOfAccountsPage'))
const InvoicesPage          = lazy(() => import('../modules/invoices/InvoicesPage'))
const InvoiceAgingPage      = lazy(() => import('../pages/reports/InvoiceAgingPage'))
const UsersPage             = lazy(() => import('../pages/admin/UsersPage'))
const AuditLogPage          = lazy(() => import('../pages/admin/AuditLogPage'))
const ManualJournalPage     = lazy(() => import('../pages/reports/ManualJournalPage'))
const HifeCrmLandingPage    = lazy(() => import('../pages/crm/HifeCrmLandingPage'))
const PharmacyProfilePage   = lazy(() => import('../pages/crm/PharmacyProfilePage'))
const ClinicProfilePage     = lazy(() => import('../pages/crm/ClinicProfilePage'))
const UgcTrackerPage        = lazy(() => import('../pages/crm/UgcTrackerPage'))
const CrmProductsRegistryPage = lazy(() => import('../pages/crm/CrmProductsRegistryPage'))
const CrmProductDetailPage = lazy(() => import('../pages/crm/CrmProductDetailPage'))
const CrmDoctorsListPage = lazy(() => import('../pages/crm/CrmDoctorsListPage'))
const CrmDoctorProfilePage = lazy(() => import('../pages/crm/CrmDoctorProfilePage'))
const FieldVisitsListPage   = lazy(() => import('../pages/crm/FieldVisitsListPage'))
const FieldVisitPage        = lazy(() => import('../pages/crm/FieldVisitPage'))
const PharmacySmartVisitPage = lazy(() => import('../pages/crm/PharmacySmartVisitPage'))
const DoctorSmartVisitPage = lazy(() => import('../pages/crm/DoctorSmartVisitPage'))
const EveningRollupPage = lazy(() => import('../pages/crm/EveningRollupPage'))
const FacilityGraphAdminPage = lazy(() => import('../pages/crm/admin/FacilityGraphAdminPage'))
const RepAssignmentAdminPage = lazy(() => import('../pages/crm/admin/RepAssignmentAdminPage'))
const MarketingContentAdminPage = lazy(() => import('../pages/crm/admin/MarketingContentAdminPage'))
const CrmMonthlyTargetsAdminPage = lazy(() => import('../pages/crm/admin/CrmMonthlyTargetsAdminPage'))
const BattlecardCreatorAdminPage = lazy(() => import('../pages/crm/admin/BattlecardCreatorAdminPage'))
const FieldIntegrityDashboardPage = lazy(() => import('../pages/crm/admin/FieldIntegrityDashboardPage'))
const FridayReviewPage = lazy(() => import('../pages/crm/FridayReviewPage'))
const MonthlyStrategicPage = lazy(() => import('../pages/crm/MonthlyStrategicPage'))
const ManagerFacilityTransferPage = lazy(() => import('../pages/crm/manager/ManagerFacilityTransferPage'))
const ManagerWeeklySummaryPage = lazy(() => import('../pages/crm/manager/ManagerWeeklySummaryPage'))
const ManagerFollowUpQueuePage = lazy(() => import('../pages/crm/manager/ManagerFollowUpQueuePage'))
const SeedingAgreementsTrackerPage = lazy(() => import('../pages/crm/manager/SeedingAgreementsTrackerPage'))
const TerritoryEfficiencyPage = lazy(() => import('../pages/crm/manager/TerritoryEfficiencyPage'))
const FleetAssetVaultPage = lazy(() => import('../pages/crm/manager/FleetAssetVaultPage'))
const FuelManagementPage = lazy(() => import('../pages/crm/manager/FuelManagementPage'))
const FleetComplianceDashboardPage = lazy(() => import('../pages/crm/manager/FleetComplianceDashboardPage'))
const HrWorkspacePage      = lazy(() => import('../pages/hr/HrWorkspacePage'))
const OrganizationLeaveCalendarPage = lazy(() => import('../pages/hr/OrganizationLeaveCalendarPage'))
const AdvanceRequestsAdminPage = lazy(() => import('../pages/payroll/AdvanceRequestsAdminPage'))
const OnboardingDeliverablesAdminPage = lazy(() => import('../pages/payroll/OnboardingDeliverablesAdminPage'))
const RepReadinessAdminPage = lazy(() => import('../pages/payroll/RepReadinessAdminPage'))
const FleetAdminPage = lazy(() => import('../pages/fleet/FleetAdminPage'))
const RepFuelVoucherPage = lazy(() => import('../pages/fleet/RepFuelVoucherPage'))
const RepContractSignPage = lazy(() => import('../pages/hr/RepContractSignPage'))
const HrGovernanceContractsPage = lazy(() => import('../pages/hr/HrGovernanceContractsPage'))
const PharmaWarehousePage = lazy(() => import('../modules/pharma/warehouse/WarehouseQuickScanPage'))
const DocumentPipelinePage = lazy(() => import('../modules/documents/DocumentPipelinePage'))
const PhysicalStockTakePage = lazy(() => import('../modules/warehouse/PhysicalStockTakePage'))
const OpeningBalancePage = lazy(() => import('../modules/warehouse/OpeningBalancePage'))
const UnitConversionMatrixPage = lazy(() => import('../modules/warehouse/UnitConversionMatrixPage'))
const PackingListPage = lazy(() => import('../modules/warehouse/PackingListPage'))
const CustodyReconciliationPage = lazy(() => import('../modules/finance/CustodyReconciliationPage'))
const FinanceIntelligencePage = lazy(() => import('../modules/finance/FinanceIntelligencePage'))
const SspClearancePage = lazy(() => import('../modules/finance/SspClearancePage'))
const PriceOptimizerPage = lazy(() => import('../modules/finance/PriceOptimizerPage'))
const FinanceCustomersPage = lazy(() => import('../modules/finance/FinanceCustomersPage'))
const RegulatoryVerificationPage = lazy(() => import('../modules/regulatory/RegulatoryVerificationPage'))
const RegulatoryDossiersPage = lazy(() => import('../modules/regulatory/RegulatoryDossiersPage'))
const RegulatoryCoaVaultPage = lazy(() => import('../modules/regulatory/RegulatoryCoaVaultPage'))
const DfcaMirrorDashboardPage = lazy(() => import('../modules/regulatory/DfcaMirrorDashboardPage'))
const RegulatoryPipelinePage = lazy(() => import('../modules/regulatory/RegulatoryPipelinePage'))
const RegulatoryCtdVaultPage = lazy(() => import('../modules/regulatory/RegulatoryCtdVaultPage'))
const RepLeaderboardPage = lazy(() => import('../modules/pos/RepLeaderboardPage'))
const PredictiveProcurementPage = lazy(() => import('../modules/procurement/PredictiveProcurementPage'))
const FleetWarRoomPage = lazy(() => import('../modules/logistics/FleetWarRoomPage'))
const PortalLoginPage = lazy(() => import('../pages/portal/PortalLoginPage'))
const CustomerPortalDashboardPage = lazy(() => import('../pages/portal/CustomerPortalDashboardPage'))
const CustomerPortalOrderPage = lazy(() => import('../pages/portal/CustomerPortalOrderPage'))
const PortalLayout = lazy(() => import('../components/layout/PortalLayout'))
const PortalTrackPage = lazy(() => import('../pages/portal/PortalTrackPage'))
const LogisticsDashboardPage = lazy(() => import('../modules/logistics/LogisticsDashboardPage'))
const DriverManifestPage = lazy(() => import('../modules/logistics/DriverManifestPage'))
const LiveInventoryPage = lazy(() => import('../modules/commercial/LiveInventoryPage'))
const QuickInvoicePage = lazy(() => import('../modules/commercial/QuickInvoicePage'))
const ThermalReceiptPage = lazy(() => import('../modules/commercial/ThermalReceiptPage'))
const PosAgentDashboardPage = lazy(() => import('../modules/pos/PosAgentDashboardPage'))
const PosCashierCommandPage = lazy(() => import('../modules/pos/PosCashierCommandPage'))
const PosManagerGodViewPage = lazy(() => import('../modules/pos/PosManagerGodViewPage'))
const GateOrderCompletePage = lazy(() => import('../modules/pos/GateOrderCompletePage'))

function PageLoader() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 py-4 animate-in fade-in duration-200">
      <div className="space-y-2">
        <Skeleton className="h-3 w-20 rounded-md" />
        <Skeleton className="h-8 w-48 max-w-full rounded-md" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="hidden h-24 rounded-xl lg:block" />
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  )
}

function S({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
  },
  {
    path: '/register',
    element: <RegisterPage />,
  },
  {
    path: '/pending',
    element: <PendingPage />,
  },
  {
    path: '/suspended',
    element: <SuspendedPage />,
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'forex',              element: <S><ForexPage /></S> },
      { path: 'collections',        element: <Navigate to="/collections/daily" replace /> },
      { path: 'collections/daily',  element: <S><CollectionsPage defaultTab="daily" /></S> },
      { path: 'collections/due',    element: <S><CollectionsPage defaultTab="due" /></S> },
      { path: 'accounts',           element: <S><AccountsPage /></S> },
      { path: 'transfers',          element: <S><TransfersPage /></S> },
      { path: 'receivables',        element: <S><ReceivablesPage /></S> },
      { path: 'payables',           element: <S><PayablesPage /></S> },
      { path: 'expenses',           element: <S><ExpensesPage /></S> },
      { path: 'payroll/advance-requests', element: <S><AdvanceRequestsAdminPage /></S> },
      { path: 'payroll/onboarding-review', element: <S><OnboardingDeliverablesAdminPage /></S> },
      { path: 'payroll/rep-readiness', element: <S><RepReadinessAdminPage /></S> },
      { path: 'fleet/admin', element: <S><FleetAdminPage /></S> },
      { path: 'fleet/my-fuel', element: <S><RepFuelVoucherPage /></S> },
      { path: 'hr/sign-contract', element: <S><RepContractSignPage /></S> },
      { path: 'hr/governance-contracts', element: <S><HrGovernanceContractsPage /></S> },
      { path: 'payroll',            element: <S><PayrollPage /></S> },
      { path: 'hr',                 element: <S><HrWorkspacePage /></S> },
      { path: 'hr/leave-calendar',  element: <S><OrganizationLeaveCalendarPage /></S> },
      { path: 'assets',             element: <S><AssetsPage /></S> },
      { path: 'reports/balance-sheet',    element: <S><BalanceSheetPage /></S> },
      { path: 'reports/reconciliation',   element: <S><ReconciliationPage /></S> },
      { path: 'cashbook',                 element: <S><CashbookPage /></S> },
      { path: 'settings',                 element: <S><SettingsPage /></S> },
      { path: 'profile',                  element: <S><ProfilePage /></S> },
      { path: 'custody',                  element: <S><ErrorBoundary><CustodyPage /></ErrorBoundary></S> },
      { path: 'ssp-exchange',             element: <S><ErrorBoundary><SSPExchangePage /></ErrorBoundary></S> },
      { path: 'reports/discrepancy',      element: <S><DiscrepancyReportPage /></S> },
      { path: 'reports/trial-balance',    element: <S><TrialBalancePage /></S> },
      { path: 'reports/profit-and-loss',  element: <S><ProfitAndLossPage /></S> },
      { path: 'reports/cash-flow',        element: <S><CashFlowPage /></S> },
      { path: 'reports/bank-reconciliation', element: <S><BankReconciliationPage /></S> },
      { path: 'reports/journal-entries',     element: <S><JournalEntriesPage /></S> },
      { path: 'settings/accounts',        element: <S><ChartOfAccountsPage /></S> },
      { path: 'invoices',                 element: <S><InvoicesPage /></S> },
      { path: 'inventory/live',         element: <S><LiveInventoryPage /></S> },
      { path: 'sales/quick-invoice',    element: <S><QuickInvoicePage /></S> },
      { path: 'sales/receipt/:receiptRef', element: <S><ThermalReceiptPage /></S> },
      { path: 'pos/agent',              element: <S><PosAgentDashboardPage /></S> },
      { path: 'pos/cashier',            element: <S><PosCashierCommandPage /></S> },
      { path: 'pos/manager',            element: <S><PosManagerGodViewPage /></S> },
      { path: 'pos/complete',           element: <S><GateOrderCompletePage /></S> },
      { path: 'documents',                element: <S><DocumentPipelinePage /></S> },
      { path: 'pharma/warehouse',         element: <S><PharmaWarehousePage /></S> },
      { path: 'warehouse/stock-take',     element: <S><PhysicalStockTakePage /></S> },
      { path: 'warehouse/opening-balance', element: <S><OpeningBalancePage /></S> },
      { path: 'warehouse/uom-matrix',     element: <S><UnitConversionMatrixPage /></S> },
      { path: 'warehouse/packing',        element: <S><PackingListPage /></S> },
      { path: 'finance/custody-reconciliation', element: <S><CustodyReconciliationPage /></S> },
      { path: 'finance/intelligence', element: <S><FinanceIntelligencePage /></S> },
      { path: 'finance/ssp-clearance', element: <S><SspClearancePage /></S> },
      { path: 'finance/price-optimizer', element: <S><PriceOptimizerPage /></S> },
      { path: 'finance/customers', element: <S><FinanceCustomersPage /></S> },
      { path: 'pos/leaderboard', element: <S><RepLeaderboardPage /></S> },
      { path: 'logistics/dashboard', element: <S><LogisticsDashboardPage /></S> },
      { path: 'logistics/war-room', element: <S><FleetWarRoomPage /></S> },
      { path: 'logistics/manifest/:manifestId/driver', element: <S><DriverManifestPage /></S> },
      { path: 'procurement/predictive', element: <S><PredictiveProcurementPage /></S> },
      { path: 'regulatory/verification', element: <S><RegulatoryVerificationPage /></S> },
      { path: 'regulatory/dossiers', element: <S><RegulatoryDossiersPage /></S> },
      { path: 'regulatory/coa-vault', element: <S><RegulatoryCoaVaultPage /></S> },
      { path: 'regulatory/dfca-mirror', element: <S><DfcaMirrorDashboardPage /></S> },
      { path: 'regulatory/pipeline', element: <S><RegulatoryPipelinePage /></S> },
      { path: 'regulatory/ctd-vault', element: <S><RegulatoryCtdVaultPage /></S> },
      { path: 'crm',                      element: <S><HifeCrmLandingPage /></S> },
      { path: 'crm/pharmacies/:id',       element: <S><PharmacyProfilePage /></S> },
      { path: 'crm/clinics/:id',          element: <S><ClinicProfilePage /></S> },
      { path: 'crm/ugc',                  element: <S><UgcTrackerPage /></S> },
      { path: 'crm/products',             element: <S><CrmProductsRegistryPage /></S> },
      { path: 'crm/products/:productId',  element: <S><CrmProductDetailPage /></S> },
      { path: 'crm/doctors',               element: <S><CrmDoctorsListPage /></S> },
      { path: 'crm/doctors/:doctorId',    element: <S><CrmDoctorProfilePage /></S> },
      { path: 'crm/field-visits',         element: <S><FieldVisitsListPage /></S> },
      { path: 'crm/field-visits/new',     element: <S><FieldVisitPage /></S> },
      { path: 'crm/field-visits/:id',     element: <S><FieldVisitPage /></S> },
      { path: 'crm/smart-visits/pharmacy', element: <S><PharmacySmartVisitPage /></S> },
      { path: 'crm/smart-visits/doctor',   element: <S><DoctorSmartVisitPage /></S> },
      { path: 'crm/evening-rollup',       element: <S><EveningRollupPage /></S> },
      { path: 'crm/admin/facilities',     element: <S><FacilityGraphAdminPage /></S> },
      { path: 'crm/admin/rep-assignments', element: <S><RepAssignmentAdminPage /></S> },
      { path: 'crm/admin/product-messaging', element: <S><MarketingContentAdminPage /></S> },
      { path: 'crm/admin/battlecards', element: <S><BattlecardCreatorAdminPage /></S> },
      { path: 'crm/admin/monthly-targets', element: <S><CrmMonthlyTargetsAdminPage /></S> },
      { path: 'crm/admin/field-integrity', element: <S><FieldIntegrityDashboardPage /></S> },
      { path: 'crm/manager/facility-transfer', element: <S><ManagerFacilityTransferPage /></S> },
      { path: 'crm/manager/weekly-summary', element: <S><ManagerWeeklySummaryPage /></S> },
      { path: 'crm/manager/follow-up-queue', element: <S><ManagerFollowUpQueuePage /></S> },
      { path: 'crm/manager/seeding-tracker', element: <S><SeedingAgreementsTrackerPage /></S> },
      { path: 'crm/manager/territory-efficiency', element: <S><TerritoryEfficiencyPage /></S> },
      { path: 'crm/manager/fleet-asset-vault', element: <S><FleetAssetVaultPage /></S> },
      { path: 'crm/manager/fuel-management', element: <S><FuelManagementPage /></S> },
      { path: 'crm/manager/fleet-compliance', element: <S><FleetComplianceDashboardPage /></S> },
      { path: 'crm/friday-review',       element: <S><FridayReviewPage /></S> },
      { path: 'crm/monthly-strategic',    element: <S><MonthlyStrategicPage /></S> },
      { path: 'reports/invoice-aging',    element: <S><InvoiceAgingPage /></S> },
      { path: 'admin/users',              element: <S><UsersPage /></S> },
      { path: 'admin/audit-log',          element: <S><AuditLogPage /></S> },
      { path: 'reports/manual-journal',   element: <S><ManualJournalPage /></S> },
    ],
  },
  {
    path: '/portal/login',
    element: (
      <S>
        <PortalLoginPage />
      </S>
    ),
  },
  {
    path: '/portal/track/:slug',
    element: (
      <S>
        <PortalTrackPage />
      </S>
    ),
  },
  {
    path: '/portal',
    element: (
      <PortalProtectedRoute>
        <S>
          <PortalLayout />
        </S>
      </PortalProtectedRoute>
    ),
    children: [
      { index: true, element: <S><CustomerPortalDashboardPage /></S> },
      { path: 'order', element: <S><CustomerPortalOrderPage /></S> },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
  },
])
