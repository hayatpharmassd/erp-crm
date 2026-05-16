import type {
  IndustryCapability,
  IndustryProfile,
  IndustryType,
  InvoiceGridColumnDef,
} from './types'

const CORE_INVOICE_COLUMNS: InvoiceGridColumnDef[] = [
  { id: 'invoice_number', label: 'Invoice #', kind: 'core' },
  { id: 'customer', label: 'Customer', kind: 'core' },
  { id: 'date', label: 'Date', kind: 'core' },
  { id: 'total', label: 'Total', align: 'right', kind: 'core' },
  { id: 'paid', label: 'Paid', align: 'right', kind: 'core' },
  { id: 'balance', label: 'Balance', align: 'right', kind: 'core' },
  { id: 'aging', label: 'Aging', align: 'center', kind: 'core' },
  { id: 'status', label: 'Status', align: 'center', kind: 'core' },
]

function caps(
  partial: Partial<Record<IndustryCapability, boolean>>,
): Record<IndustryCapability, boolean> {
  const all: IndustryCapability[] = [
    'stock_batches',
    'expiry_tracking',
    'atc_codes',
    'gxp_audit',
    'gs1_scan',
    'carton_check_in',
    'cold_chain',
    'general_stock',
    'project_id',
    'dense_invoice_grid',
  ]
  const out = {} as Record<IndustryCapability, boolean>
  for (const key of all) {
    out[key] = partial[key] === true
  }
  return out
}

const PHARMA_INVOICE_EXT: InvoiceGridColumnDef[] = [
  { id: 'batch_ref', label: 'Batch', kind: 'industry' },
  { id: 'expiry', label: 'Expiry', kind: 'industry', align: 'center' },
  { id: 'atc', label: 'ATC', kind: 'industry' },
]

const FMCG_INVOICE_EXT: InvoiceGridColumnDef[] = [
  { id: 'general_stock', label: 'General Stock', kind: 'industry' },
]

const INDUSTRIAL_INVOICE_EXT: InvoiceGridColumnDef[] = [
  { id: 'project_id', label: 'Project ID', kind: 'industry' },
  { id: 'general_stock', label: 'Stock / SKU', kind: 'industry' },
]

export const INDUSTRY_REGISTRY: Record<IndustryType, IndustryProfile> = {
  WHOLESALE: {
    type: 'WHOLESALE',
    label: 'Wholesale',
    shortDescription: 'Core ledger, invoicing, and collections without industry-specific inventory lanes.',
    capabilities: caps({}),
    inventoryStockLabel: 'Stock',
    invoiceExtensionColumns: [],
    sidebarNav: [],
  },
  PHARMA: {
    type: 'PHARMA',
    label: 'Pharma (GxP)',
    shortDescription:
      'Stock batches, FEFO expiry, ATC codes, GS1 scan, cold-chain, and immutable GxP invoice audit.',
    capabilities: caps({
      stock_batches: true,
      expiry_tracking: true,
      atc_codes: true,
      gxp_audit: true,
      gs1_scan: true,
      carton_check_in: true,
      cold_chain: true,
      dense_invoice_grid: true,
    }),
    inventoryStockLabel: 'Batch / LSU',
    invoiceExtensionColumns: PHARMA_INVOICE_EXT,
    sidebarNav: [
      {
        label: 'Pharma warehouse',
        path: '/pharma/warehouse',
        module: 'pharma_erp',
        insertAfterPath: '/invoices',
      },
    ],
  },
  FMCG: {
    type: 'FMCG',
    label: 'FMCG',
    shortDescription: 'Fast-moving consumer goods — general stock SKUs instead of regulated batch genealogy.',
    capabilities: caps({
      general_stock: true,
      expiry_tracking: true,
    }),
    inventoryStockLabel: 'General Stock',
    invoiceExtensionColumns: FMCG_INVOICE_EXT,
    sidebarNav: [],
  },
  INDUSTRIAL: {
    type: 'INDUSTRIAL',
    label: 'Industrial',
    shortDescription: 'Project-centric billing and stock references for equipment and job costing.',
    capabilities: caps({
      general_stock: true,
      project_id: true,
    }),
    inventoryStockLabel: 'Stock / SKU',
    invoiceExtensionColumns: INDUSTRIAL_INVOICE_EXT,
    sidebarNav: [],
  },
}

export function getIndustryProfile(type: IndustryType): IndustryProfile {
  return INDUSTRY_REGISTRY[type]
}

export function getInvoiceGridColumns(type: IndustryType): InvoiceGridColumnDef[] {
  const profile = getIndustryProfile(type)
  return [...CORE_INVOICE_COLUMNS, ...profile.invoiceExtensionColumns]
}

export function hasIndustryCapability(
  type: IndustryType,
  capability: IndustryCapability,
): boolean {
  return getIndustryProfile(type).capabilities[capability] === true
}
