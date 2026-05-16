import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  TrendingUp,
  ClipboardList,
  ClipboardCheck,
  Wallet,
  ArrowLeftRight,
  BookOpen,
  BarChart3,
  FileText,
  CreditCard,
  ReceiptText,
  Receipt,
  Users,
  Building2,
  Scale,
  AlignJustify,
  ArrowUpDown,
  Landmark,
  Clock,
  AlertTriangle,
  PenLine,
  ListTree,
  UserCog,
  ScrollText,
  Settings,
  User,
  ChevronLeft,
  ChevronRight,
  X,
  HeartPulse,
  Briefcase,
  CalendarDays,
  NotebookPen,
  LayoutGrid,
  Megaphone,
  Target,
  WalletCards,
  GraduationCap,
  Layers,
  Radar,
  Shuffle,
  ListTodo,
  Sprout,
  Truck,
  Fuel,
  FilePenLine,
  ChartColumnIncreasing,
  PackageSearch,
  Package,
  Grid3x3,
  Route,
  Banknote,
  FileStack,
  ShoppingCart,
  Boxes,
  Shield,
  Brain,
  Trophy,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useAuth } from '../../hooks/useAuth'
import { useSettingsStore } from '../../store/useSettingsStore'
import { mergeIndustryNavIntoItems } from '@/modules/industry/industryNav'
import { canAccessModule, parseUserModulesAccess } from '../../modules/admin/userModuleAccess'
import { HIFE_CRM_NAV_ROLES } from '../../modules/hife/hifeCrmAccess'
import type { AppRole } from '../../types'
import {
  CUSTODY_NAV_ROLES,
  custodyNavBypassCashbookModule,
  effectiveAppRole,
  hasSuperuserSidebarAccess,
} from '../../core/custody/custodyAccess'
import { PAYROLL_HR_MANAGE_ROLES } from '../../modules/payroll/payrollStaffAccess'
import { NavGroup } from '@/components/layout/NavGroup'
import RepBattleWidget from '@/components/gamification/RepBattleWidget'
import PmFeedbackButton from '@/components/feedback/PmFeedbackButton'

interface NavItem {
  label: string
  path: string
  icon: React.ElementType
  module?: string
  minRole?: AppRole
  allowedRoles?: AppRole[]
}

interface NavSection {
  heading?: string
  items: NavItem[]
}

const ALL_READ: AppRole[] = [
  'wholesale_manager',
  'operations_manager',
  'accounting_assistant',
  'accountant',
  'auditor',
  'ceo',
  'admin',
]

const EXPENSE_CLAIM_NAV_ROLES: AppRole[] = [
  'pos_attendant',
  'cashier',
  'sales_representative',
  'marketing_representative',
  'wholesale_manager',
  'operations_manager',
  'hr_admin',
]

const CRM_MANAGER_NAV_ROLES: AppRole[] = ['wholesale_manager', 'operations_manager', 'admin', 'ceo']

const COMMERCIAL_SALES_NAV_ROLES: AppRole[] = [
  'sales_representative',
  'marketing_representative',
  'store_manager',
  'wholesale_manager',
  'accounting_assistant',
  'accountant',
  'auditor',
  'ceo',
  'admin',
]

const POS_AGENT_NAV_ROLES: AppRole[] = [
  'pos_attendant',
  'sales_representative',
  'marketing_representative',
  'store_manager',
  'wholesale_manager',
  'admin',
  'ceo',
]

const POS_CASHIER_NAV_ROLES: AppRole[] = ['cashier', 'admin', 'ceo']

const POS_MANAGER_GOD_NAV_ROLES: AppRole[] = [
  'wholesale_manager',
  'operations_manager',
  'admin',
  'ceo',
]

const HIFE_CRM_HOME: NavItem[] = [
  { label: 'HIFE CRM', path: '/crm', icon: HeartPulse, module: 'hife_crm', allowedRoles: [...HIFE_CRM_NAV_ROLES] as AppRole[] },
]

/** Nested under accordion "Commercial Operations" (closed by default). */
const COMMERCIAL_OPERATIONS_NAV: NavItem[] = [
  {
    label: 'CRM facilities',
    path: '/crm/admin/facilities',
    icon: Building2,
    module: 'hife_crm',
    allowedRoles: ['admin', 'ceo'],
  },
  {
    label: 'CRM rep assignments',
    path: '/crm/admin/rep-assignments',
    icon: LayoutGrid,
    module: 'hife_crm',
    allowedRoles: ['admin', 'ceo'],
  },
  {
    label: 'CRM product messaging',
    path: '/crm/admin/product-messaging',
    icon: Megaphone,
    module: 'hife_crm',
    allowedRoles: ['admin', 'ceo'],
  },
  {
    label: 'CRM battlecards',
    path: '/crm/admin/battlecards',
    icon: Layers,
    module: 'hife_crm',
    allowedRoles: ['admin', 'ceo'],
  },
  {
    label: 'CRM monthly targets',
    path: '/crm/admin/monthly-targets',
    icon: Target,
    module: 'hife_crm',
    allowedRoles: ['admin', 'ceo'],
  },
  {
    label: 'CRM field integrity',
    path: '/crm/admin/field-integrity',
    icon: Radar,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM facility transfer',
    path: '/crm/manager/facility-transfer',
    icon: Shuffle,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM manager weekly summary',
    path: '/crm/manager/weekly-summary',
    icon: PenLine,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM manager follow-up queue',
    path: '/crm/manager/follow-up-queue',
    icon: ListTodo,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM seeding agreements',
    path: '/crm/manager/seeding-tracker',
    icon: Sprout,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM territory efficiency',
    path: '/crm/manager/territory-efficiency',
    icon: ChartColumnIncreasing,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
]

/** Nested under accordion "Fleet & Assets" — registry stays standalone below. */
const FLEET_ASSETS_NAV: NavItem[] = [
  {
    label: 'CRM fleet asset vault',
    path: '/crm/manager/fleet-asset-vault',
    icon: PackageSearch,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM fuel management',
    path: '/crm/manager/fuel-management',
    icon: Fuel,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
  {
    label: 'CRM fleet integrity',
    path: '/crm/manager/fleet-compliance',
    icon: ClipboardCheck,
    module: 'hife_crm',
    allowedRoles: CRM_MANAGER_NAV_ROLES,
  },
]

/** Admin fleet registry outside accordions */
const FLEET_REGISTRY_NAV: NavItem[] = [
  { label: 'Fleet registry (SS/KE)', path: '/fleet/admin', icon: Truck, allowedRoles: ['admin', 'ceo'] },
]

const PERFORMANCE_AUDIT_NAV: NavItem[] = [
  {
    label: 'Friday review',
    path: '/crm/friday-review',
    icon: NotebookPen,
    module: 'hife_crm',
    allowedRoles: [
      'sales_representative',
      'marketing_representative',
      'admin',
      'ceo',
      'wholesale_manager',
      'operations_manager',
    ],
  },
  {
    label: 'Monthly strategic',
    path: '/crm/monthly-strategic',
    icon: BarChart3,
    module: 'hife_crm',
    allowedRoles: [
      'sales_representative',
      'marketing_representative',
      'admin',
      'ceo',
      'wholesale_manager',
      'operations_manager',
    ],
  },
]

const OPERATIONS_TOP_NAV: NavItem[] = [
  {
    label: 'Forex Rates',
    path: '/forex',
    icon: TrendingUp,
    module: 'forex',
    allowedRoles: ['wholesale_manager', 'operations_manager', 'accountant', 'auditor', 'ceo', 'admin'],
  },
  { label: 'Daily Collections', path: '/collections/daily', icon: ClipboardList, module: 'daily_collections', allowedRoles: ALL_READ },
  { label: 'Due Collections', path: '/collections/due', icon: ClipboardCheck, module: 'due_collections', allowedRoles: ALL_READ },
]

const OPERATIONS_BOTTOM_NAV: NavItem[] = [
  { label: 'Cash Custody', path: '/custody', icon: Wallet, module: 'cashbook', allowedRoles: CUSTODY_NAV_ROLES },
  { label: 'SSP Exchange', path: '/ssp-exchange', icon: ArrowLeftRight, module: 'cashbook', allowedRoles: ['accounting_assistant', 'admin'] },
]

// Operations links are split across NavGroup buckets (see renderOperationsSection).
const NAV_SECTIONS: NavSection[] = [
  {
    items: [{ label: 'Dashboard', path: '/', icon: LayoutDashboard }],
  },
  {
    heading: 'Operations',
    items: [],
  },
  {
    heading: 'Cashbook',
    items: [
      {
        label: 'Cashbook Ledger',
        path: '/cashbook',
        icon: BookOpen,
        module: 'cashbook',
        allowedRoles: ['wholesale_manager', 'accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Reconciliation',
        path: '/reports/reconciliation',
        icon: BarChart3,
        module: 'cashbook',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
    ],
  },
  {
    heading: 'Human resources',
    items: [
      {
        label: 'HR workspace',
        path: '/hr',
        icon: Briefcase,
        module: 'payroll',
        allowedRoles: ['hr_admin', 'admin', 'ceo'],
      },
      {
        label: 'Organization leave',
        path: '/hr/leave-calendar',
        icon: CalendarDays,
        module: 'payroll',
        allowedRoles: ['hr_admin', 'accountant', 'ceo', 'admin'],
      },
      {
        label: 'HR contracts (governance)',
        path: '/hr/governance-contracts',
        icon: ScrollText,
        module: 'payroll',
        allowedRoles: ['hr_admin', 'admin', 'ceo'],
      },
    ],
  },
  {
    heading: 'POS Gatekeeper',
    items: [
      {
        label: 'POS agent desk',
        path: '/pos/agent',
        icon: ShoppingCart,
        module: 'invoices',
        allowedRoles: [...POS_AGENT_NAV_ROLES],
      },
      {
        label: 'Cashier command',
        path: '/pos/cashier',
        icon: Banknote,
        module: 'invoices',
        allowedRoles: [...POS_CASHIER_NAV_ROLES],
      },
      {
        label: 'Manager god-view',
        path: '/pos/manager',
        icon: Shield,
        module: 'invoices',
        allowedRoles: [...POS_MANAGER_GOD_NAV_ROLES],
      },
      {
        label: 'SSP clearance',
        path: '/finance/ssp-clearance',
        icon: ArrowLeftRight,
        module: 'invoices',
        allowedRoles: ['cashier', 'wholesale_manager', 'accountant', 'admin', 'ceo', 'operations_manager'],
      },
    ],
  },
  {
    heading: 'Commercial',
    items: [
      {
        label: 'Live inventory',
        path: '/inventory/live',
        icon: Boxes,
        module: 'invoices',
        allowedRoles: [...COMMERCIAL_SALES_NAV_ROLES],
      },
      {
        label: 'Fast-sale POS',
        path: '/sales/quick-invoice',
        icon: ShoppingCart,
        module: 'invoices',
        allowedRoles: [...COMMERCIAL_SALES_NAV_ROLES],
      },
      {
        label: 'Invoices',
        path: '/invoices',
        icon: FileText,
        module: 'invoices',
        allowedRoles: [...COMMERCIAL_SALES_NAV_ROLES],
      },
      {
        label: 'Documents',
        path: '/documents',
        icon: FileStack,
        module: 'invoices',
        allowedRoles: [...COMMERCIAL_SALES_NAV_ROLES],
      },
      {
        label: 'Rep leaderboard',
        path: '/pos/leaderboard',
        icon: Trophy,
        module: 'invoices',
        allowedRoles: [
          'sales_representative',
          'marketing_representative',
          'wholesale_manager',
          'admin',
          'ceo',
        ],
      },
    ],
  },
  {
    heading: 'Finance',
    items: [
      {
        label: 'Opening balance',
        path: '/warehouse/opening-balance',
        icon: Package,
        module: 'invoices',
        allowedRoles: ['store_manager', 'wholesale_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'UOM matrix',
        path: '/warehouse/uom-matrix',
        icon: Grid3x3,
        module: 'invoices',
        allowedRoles: ['store_manager', 'wholesale_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Stock-take',
        path: '/warehouse/stock-take',
        icon: ClipboardCheck,
        module: 'invoices',
        allowedRoles: ['store_manager', 'wholesale_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Packing',
        path: '/warehouse/packing',
        icon: Package,
        module: 'invoices',
        allowedRoles: ['store_manager', 'wholesale_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Logistics',
        path: '/logistics/dashboard',
        icon: Route,
        module: 'invoices',
        allowedRoles: ['store_manager', 'wholesale_manager', 'operations_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Fleet war room',
        path: '/logistics/war-room',
        icon: Route,
        module: 'invoices',
        allowedRoles: ['store_manager', 'wholesale_manager', 'operations_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Predictive procurement',
        path: '/procurement/predictive',
        icon: BarChart3,
        module: 'pharma_erp',
        allowedRoles: ['store_manager', 'wholesale_manager', 'operations_manager', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Regulatory verification',
        path: '/regulatory/verification',
        icon: Scale,
        module: 'pharma_erp',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'auditor', 'store_manager'],
      },
      {
        label: 'CTD & notifications',
        path: '/regulatory/dossiers',
        icon: Scale,
        module: 'pharma_erp',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'store_manager'],
      },
      {
        label: 'CoA vault',
        path: '/regulatory/coa-vault',
        icon: Scale,
        module: 'pharma_erp',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'store_manager'],
      },
      {
        label: 'DFCA mirror',
        path: '/regulatory/dfca-mirror',
        icon: Scale,
        module: 'pharma_erp',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'auditor'],
      },
      {
        label: 'Regulatory Control Center',
        path: '/regulatory/pipeline',
        icon: Scale,
        module: 'pharma_erp',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'store_manager'],
      },
      {
        label: 'CTD vault',
        path: '/regulatory/ctd-vault',
        icon: Scale,
        module: 'pharma_erp',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'store_manager'],
      },
      {
        label: 'Executive intelligence',
        path: '/finance/intelligence',
        icon: BarChart3,
        module: 'accounts',
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin', 'wholesale_manager'],
      },
      {
        label: 'AI price optimizer',
        path: '/finance/price-optimizer',
        icon: Brain,
        module: 'accounts',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'operations_manager'],
      },
      {
        label: 'Customers & portal',
        path: '/finance/customers',
        icon: Users,
        module: 'accounts',
        allowedRoles: ['wholesale_manager', 'accountant', 'admin', 'ceo', 'store_manager'],
      },
      {
        label: 'Custody reconciliation',
        path: '/finance/custody-reconciliation',
        icon: Banknote,
        module: 'accounts',
        allowedRoles: ['accounting_assistant', 'accountant', 'admin', 'ceo'],
      },
      {
        label: 'Accounts',
        path: '/accounts',
        icon: CreditCard,
        module: 'accounts',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Transfers',
        path: '/transfers',
        icon: ArrowLeftRight,
        module: 'transfers',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Receivables',
        path: '/receivables',
        icon: ReceiptText,
        module: 'receivables',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Payables',
        path: '/payables',
        icon: Receipt,
        module: 'payables',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Expenses',
        path: '/expenses',
        icon: Receipt,
        module: 'expenses',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin', 'hr_admin'],
      },
      {
        label: 'Expense claims',
        path: '/expenses',
        icon: Receipt,
        module: 'expenses',
        allowedRoles: EXPENSE_CLAIM_NAV_ROLES,
      },
      {
        label: 'Payroll',
        path: '/payroll',
        icon: Users,
        module: 'payroll',
        allowedRoles: ['hr_admin', 'accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'EWA approvals',
        path: '/payroll/advance-requests',
        icon: WalletCards,
        module: 'payroll',
        allowedRoles: [...PAYROLL_HR_MANAGE_ROLES] as AppRole[],
      },
      {
        label: 'Onboarding deliverables',
        path: '/payroll/onboarding-review',
        icon: GraduationCap,
        module: 'payroll',
        allowedRoles: [...PAYROLL_HR_MANAGE_ROLES] as AppRole[],
      },
      {
        label: 'Rep readiness',
        path: '/payroll/rep-readiness',
        icon: ClipboardCheck,
        module: 'payroll',
        allowedRoles: [...PAYROLL_HR_MANAGE_ROLES] as AppRole[],
      },
      {
        label: 'Assets',
        path: '/assets',
        icon: Building2,
        module: 'assets',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
    ],
  },
  {
    heading: 'Reports',
    items: [
      {
        label: 'Balance Sheet',
        path: '/reports/balance-sheet',
        icon: Scale,
        module: 'reports',
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Journal Entries',
        path: '/reports/journal-entries',
        icon: AlignJustify,
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Trial Balance',
        path: '/reports/trial-balance',
        icon: BarChart3,
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Income Statement',
        path: '/reports/profit-and-loss',
        icon: TrendingUp,
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Cash Flow',
        path: '/reports/cash-flow',
        icon: ArrowUpDown,
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Bank Reconciliation',
        path: '/reports/bank-reconciliation',
        icon: Landmark,
        allowedRoles: ['accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Invoice Aging',
        path: '/reports/invoice-aging',
        icon: Clock,
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Discrepancy',
        path: '/reports/discrepancy',
        icon: AlertTriangle,
        module: 'cashbook',
        allowedRoles: ['accounting_assistant', 'accountant', 'auditor', 'ceo', 'admin'],
      },
      {
        label: 'Manual Journal',
        path: '/reports/manual-journal',
        icon: PenLine,
        allowedRoles: ['accountant', 'admin'],
      },
    ],
  },
  {
    heading: 'Administration',
    items: [
      { label: 'Chart of Accounts', path: '/settings/accounts', icon: ListTree, allowedRoles: ['accountant', 'admin'] },
      { label: 'Administration', path: '/admin/users', icon: UserCog, minRole: 'admin' },
      { label: 'Audit Log', path: '/admin/audit-log', icon: ScrollText, minRole: 'admin' },
      { label: 'Settings', path: '/settings', icon: Settings, minRole: 'admin' },
    ],
  },
  {
    items: [
      { label: 'Profile', path: '/profile', icon: User },
      {
        label: 'Fuel voucher',
        path: '/fleet/my-fuel',
        icon: Fuel,
        allowedRoles: ['sales_representative', 'marketing_representative'],
      },
      {
        label: 'Sign contract',
        path: '/hr/sign-contract',
        icon: FilePenLine,
        allowedRoles: ['sales_representative', 'marketing_representative', 'admin', 'ceo'],
      },
      { label: 'Expense claims', path: '/expenses', icon: Receipt, module: 'expenses' },
    ],
  },
]

interface Props {
  isOpen: boolean
  onClose: () => void
  collapsed?: boolean
  onToggleCollapse?: () => void
}

export default function Sidebar({ isOpen, onClose, collapsed = false, onToggleCollapse }: Props) {
  const { can, profile, role, session } = useAuth()
  const modulesEnabled = useSettingsStore((s) => s.modulesEnabled)
  const industryType = useSettingsStore((s) => s.industryType)
  const companyName = useSettingsStore((s) => s.companyName)
  const effectiveRole = effectiveAppRole(profile, role, session)

  function visible(item: NavItem) {
    const custodyNavBypass =
      item.path === '/custody' && effectiveRole !== null && custodyNavBypassCashbookModule(effectiveRole)
    if (item.module && !custodyNavBypass) {
      const userAccess = parseUserModulesAccess(profile?.modules_access ?? null)
      const isAdmin = effectiveRole === 'admin'
      if (
        !canAccessModule({
          module: item.module,
          orgModules: modulesEnabled,
          userAccess,
          roleAllowed: true,
          isAdmin,
        })
      ) {
        return false
      }
    }
    if (effectiveRole !== null && hasSuperuserSidebarAccess(effectiveRole)) return true
    if (item.allowedRoles) return effectiveRole !== null && item.allowedRoles.includes(effectiveRole)
    if (item.minRole && !can(item.minRole)) return false
    return true
  }

  const isExpanded = !collapsed
  const initials = (profile?.full_name || profile?.email || '?').charAt(0).toUpperCase()

  function renderNavItem(item: NavItem) {
    const Icon = item.icon
    const linkKey = `${item.path}::${item.label}`
    const link = (
      <NavLink
        key={linkKey}
        to={item.path}
        end={item.path === '/'}
        onClick={onClose}
        className={({ isActive }) =>
          cn(
            'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm font-medium transition-colors outline-none',
            isExpanded ? '' : 'justify-center',
            isActive
              ? 'bg-white text-neutral-900 shadow-sm ring-1 ring-neutral-200/80'
              : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900',
          )
        }
      >
        <Icon className="w-4 h-4 shrink-0" />
        {isExpanded && <span className="truncate">{item.label}</span>}
      </NavLink>
    )

    if (!isExpanded) {
      return (
        <Tooltip key={linkKey}>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right">{item.label}</TooltipContent>
        </Tooltip>
      )
    }
    return link
  }

  function renderOperationsSection(si: number) {
    const top = OPERATIONS_TOP_NAV.filter(visible)
    const crmHome = HIFE_CRM_HOME.filter(visible)
    const commercialOps = COMMERCIAL_OPERATIONS_NAV.filter(visible)
    const fleetAssets = FLEET_ASSETS_NAV.filter(visible)
    const fleetRegistry = FLEET_REGISTRY_NAV.filter(visible)
    const performance = PERFORMANCE_AUDIT_NAV.filter(visible)
    const bottom = OPERATIONS_BOTTOM_NAV.filter(visible)

    const hasAny =
      top.length > 0 ||
      crmHome.length > 0 ||
      commercialOps.length > 0 ||
      fleetAssets.length > 0 ||
      fleetRegistry.length > 0 ||
      performance.length > 0 ||
      bottom.length > 0
    if (!hasAny) return null

    return (
      <div key={`operations-${si}`} className={si > 0 ? 'pt-3' : ''}>
        {isExpanded && (
          <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-neutral-500 select-none">
            Operations
          </p>
        )}
        {!isExpanded && si > 0 && <div className="border-t border-neutral-200 mx-1 mb-2" />}
        <div className="space-y-0.5">
          {top.map((item) => renderNavItem(item))}
          {crmHome.map((item) => renderNavItem(item))}
          {commercialOps.length > 0 ? (
            <NavGroup label="Commercial Operations" icon={Layers} collapsed={!isExpanded}>
              {commercialOps.map((item) => renderNavItem(item))}
            </NavGroup>
          ) : null}
          {fleetAssets.length > 0 ? (
            <NavGroup label="Fleet & Assets" icon={Truck} collapsed={!isExpanded}>
              {fleetAssets.map((item) => renderNavItem(item))}
            </NavGroup>
          ) : null}
          {fleetRegistry.map((item) => renderNavItem(item))}
          {performance.map((item) => renderNavItem(item))}
          {bottom.map((item) => renderNavItem(item))}
        </div>
      </div>
    )
  }

  return (
    <TooltipProvider delayDuration={0}>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm lg:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}

      <div
        className={cn(
          'no-print fixed inset-y-0 left-0 z-40 transform transition-transform duration-200 ease-in-out',
          isOpen ? 'translate-x-0' : '-translate-x-full',
          'lg:relative lg:inset-auto lg:translate-x-0 lg:z-auto lg:h-full shrink-0',
        )}
      >
        <aside
          className={cn(
            'flex h-full flex-col bg-[#F7F9FB] text-[#1F2937] border-r border-[#E0E3E6] transition-[width] duration-200 overflow-hidden',
            isExpanded ? 'w-56' : 'w-14',
          )}
        >
          <div className="shrink-0 flex h-14 items-center justify-between border-b border-[#E0E3E6] bg-[#F7F9FB] px-3 gap-2">
            {isExpanded ? (
              <span className="text-sm font-semibold text-neutral-900 truncate">{companyName}</span>
            ) : (
              <div className="w-7 h-7 rounded-md bg-white flex items-center justify-center text-neutral-800 text-xs font-bold shrink-0 mx-auto shadow-sm ring-1 ring-neutral-200">
                {companyName.charAt(0)}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden rounded-md p-1 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors shrink-0"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <ScrollArea className="flex-1 min-h-0">
            <nav className="px-2 py-2 space-y-0.5">
              {NAV_SECTIONS.map((section, si) => {
                if (section.heading === 'Operations' && section.items.length === 0) {
                  return renderOperationsSection(si)
                }
                const baseItems =
                  section.heading === 'Finance'
                    ? mergeIndustryNavIntoItems(section.items, industryType, (d) => ({
                        label: d.label,
                        path: d.path,
                        icon: d.icon,
                        module: d.module,
                        allowedRoles: [
                          'wholesale_manager',
                          'accounting_assistant',
                          'accountant',
                          'admin',
                          'ceo',
                        ] as AppRole[],
                      }))
                    : section.items
                const visibleItems = baseItems.filter(visible)
                if (!visibleItems.length) return null
                return (
                  <div key={si} className={si > 0 ? 'pt-3' : ''}>
                    {section.heading && isExpanded && (
                      <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-neutral-500 select-none">
                        {section.heading}
                      </p>
                    )}
                    {!isExpanded && si > 0 && section.heading && (
                      <div className="border-t border-neutral-200 mx-1 mb-2" />
                    )}
                    {visibleItems.map((item) => renderNavItem(item))}
                  </div>
                )
              })}
            </nav>
          </ScrollArea>

          <div className="shrink-0 border-t border-[#E0E3E6] bg-[#F7F9FB] px-2 py-2 space-y-1">
            <PmFeedbackButton expanded={isExpanded} />
            {isExpanded &&
            effectiveRole &&
            ['sales_representative', 'marketing_representative', 'wholesale_manager', 'admin', 'ceo'].includes(
              effectiveRole,
            ) ? (
              <RepBattleWidget expanded />
            ) : null}
            {isExpanded ? (
              <div className="flex items-center gap-2.5 px-2 py-1.5 rounded-md">
                <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center text-neutral-800 text-[10px] font-semibold shrink-0 shadow-sm ring-1 ring-neutral-200">
                  {initials}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-neutral-900 leading-tight">
                    {profile?.full_name || profile?.email}
                  </p>
                  <p className="text-[10px] capitalize text-neutral-500 leading-tight">
                    {profile?.app_role?.replace(/_/g, ' ')}
                  </p>
                </div>
              </div>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="w-7 h-7 rounded-full bg-white flex items-center justify-center text-neutral-800 text-xs font-semibold mx-auto cursor-default shadow-sm ring-1 ring-neutral-200">
                    {initials}
                  </div>
                </TooltipTrigger>
                <TooltipContent side="right">{profile?.full_name || profile?.email}</TooltipContent>
              </Tooltip>
            )}

            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                className={cn(
                  'hidden lg:flex w-full items-center rounded-md px-2 py-1.5 text-xs text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 transition-colors gap-2',
                  !isExpanded && 'justify-center',
                )}
                title={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              >
                {isExpanded ? (
                  <>
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Collapse</span>
                  </>
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </aside>
      </div>
    </TooltipProvider>
  )
}
