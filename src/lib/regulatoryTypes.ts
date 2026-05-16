export type RegulatoryProductStatus =
  | 'notification_pending'
  | 'authorized_for_import'
  | 'seized_recalled'

export const REGULATORY_STATUS_LABELS: Record<RegulatoryProductStatus, string> = {
  notification_pending: 'Notification pending',
  authorized_for_import: 'Authorized for import',
  seized_recalled: 'Seized / recalled',
}

export const CTD_MODULE_LABELS: Record<number, string> = {
  1: 'Module 1 — Administrative',
  2: 'Module 2 — Quality Overall Summary',
  3: 'Module 3 — Quality',
  4: 'Module 4 — Non-clinical',
  5: 'Module 5 — Clinical',
}

export type VerificationLine = {
  line_no: number
  generic_name: string
  brand_name: string
  strength: string
  quantity: number
  batch_no: string
  expiry_date: string | null
  country_of_origin: string
  regulatory_status: string
  stock_batch_id: string
  product_id: string
}

export type SdraRegistration = {
  country: string
  authority?: string
  registration_no?: string
  status?: string
  registered_at?: string
}
