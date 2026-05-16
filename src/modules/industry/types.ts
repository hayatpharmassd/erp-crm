/** Canonical business modes — stored on system_settings.industry_type and modules_enabled.industry_type. */
export type IndustryType = 'WHOLESALE' | 'PHARMA' | 'FMCG' | 'INDUSTRIAL'

export const INDUSTRY_TYPES: IndustryType[] = ['WHOLESALE', 'PHARMA', 'FMCG', 'INDUSTRIAL']

export const DEFAULT_INDUSTRY_TYPE: IndustryType = 'WHOLESALE'

/** Capability flags — UI/RPC gates; core ledger never branches on these directly. */
export type IndustryCapability =
  | 'stock_batches'
  | 'expiry_tracking'
  | 'atc_codes'
  | 'gxp_audit'
  | 'gs1_scan'
  | 'carton_check_in'
  | 'cold_chain'
  | 'general_stock'
  | 'project_id'
  | 'dense_invoice_grid'

export interface IndustryNavDescriptor {
  label: string
  path: string
  /** Leaf module key from moduleConfig */
  module: string
  insertAfterPath: string
}

export interface InvoiceGridColumnDef {
  id: string
  label: string
  align?: 'left' | 'right' | 'center'
  /** Extension columns are industry-specific; core columns always render. */
  kind: 'core' | 'industry'
}

export interface IndustryProfile {
  type: IndustryType
  label: string
  shortDescription: string
  capabilities: Record<IndustryCapability, boolean>
  inventoryStockLabel: string
  invoiceExtensionColumns: InvoiceGridColumnDef[]
  sidebarNav: IndustryNavDescriptor[]
}
