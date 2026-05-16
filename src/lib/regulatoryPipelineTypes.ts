export type PipelineApprovalStatus = 'Approved' | 'Under Review' | 'Submitted' | 'Rejected'

export type PipelineProduct = {
  id: string
  brandName: string
  genericName: string
  manufacturer: string
  /** Optional GS1 GTIN for warehouse kill-switch lookup */
  gtin?: string
  batchNo: string
  expiry: string
  country: string
  approvalStatus: PipelineApprovalStatus
  annexIiPresent: boolean
  /** Raw CSV value: Yes / No */
  annexIiRaw: string
  dossierFolder: string
  source: string
  scannedFileCount: number
  submissionDate: string
}

export type PipelineRowView = PipelineProduct & {
  submissionDateDisplay: string
  daysSinceSubmission: number
  monthsSinceSubmission: number
  isCriticalDelay: boolean
  isOverTwelveMonths: boolean
  isOverOneYear: boolean
  delayLabel: string | null
}

/** DFCA «Authentication of Drugs» import certificate — 9-column line table */
export type AuthenticationDrugLine = {
  serialNo: number
  brandName: string
  genericName: string
  dosageFormStrength: string
  batchNumber: string
  expiryDate: string
  manufacturer: string
  countryOfOrigin: string
  quantitySupplied: number
}

export const AUTHENTICATION_OF_DRUGS_COLUMNS = [
  'S/N',
  'Brand / Trade Name',
  'Generic Name',
  'Dosage Form & Strength',
  'Batch Number',
  'Expiry Date',
  'Manufacturer (Name & Address)',
  'Country of Origin',
  'Quantity Supplied',
] as const

export type ImportFormLine = {
  line_no: number
  generic_name: string
  strength: string
  brand_name: string
  batch_no: string
  expiry_date: string | null
  country_of_origin: string
  quantity: number
  manufacturer: string
}
