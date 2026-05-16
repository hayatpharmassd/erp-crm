import { Link } from 'react-router-dom'
import { ClipboardList, FileStack, Package, ScanLine } from 'lucide-react'
import { erpCardCls } from '@/lib/erpTheme'
import WholesaleOverviewPanel from '@/modules/wholesale/WholesaleOverviewPanel'

const shortcuts = [
  {
    label: 'Document pipeline',
    desc: 'Packing lists & delivery notes',
    path: '/documents',
    icon: FileStack,
  },
  {
    label: 'Pharma warehouse',
    desc: 'GS1 scan & carton check-in',
    path: '/pharma/warehouse',
    icon: ScanLine,
  },
  {
    label: 'Stock-take',
    desc: 'Physical count & post variances',
    path: '/warehouse/stock-take',
    icon: ClipboardList,
  },
  {
    label: 'Picking & packing',
    desc: 'Tax invoices, FEFO bins & cold-chain',
    path: '/warehouse/packing',
    icon: Package,
  },
]

/** Store Manager: packing, stock-take, warehouse — no full financial truth. */
export default function StoreManagerDashboard() {
  return (
    <div className="space-y-6 max-w-5xl mx-auto text-[#1F2937]">
      <header className={`${erpCardCls} p-6`}>
        <h1 className="text-xl font-semibold">Store & warehouse</h1>
        <p className="text-sm text-[#6B7280] mt-1">
          Packing lists, physical stock-take, and FEFO picks. Financial dashboards are restricted to admin and
          finance roles.
        </p>
      </header>

      <WholesaleOverviewPanel
        title="Operational pulse"
        repProfileId={null}
      />

      <div className="grid sm:grid-cols-2 gap-3">
        {shortcuts.map(({ label, desc, path, icon: Icon }) => (
          <Link
            key={label}
            to={path}
            className={`${erpCardCls} p-4 flex gap-3 hover:bg-[#F7F9FB] transition-colors`}
          >
            <Icon className="w-5 h-5 text-[#31C48D] shrink-0" />
            <div>
              <p className="font-medium text-sm">{label}</p>
              <p className="text-xs text-[#6B7280]">{desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
