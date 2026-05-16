import type { Json } from '../../types/database'

export type HifeCustomerType = 'clinic' | 'pharmacy'
export type PenetrationGoNoGo = 'go' | 'no_go' | 'hold'

export interface HifeClinicFieldRow {
  id: string
  name: string
  customer_type: string
  territory_zone: string | null
  address_line: string | null
  city: string | null
  location: string | null
  contact_number: string | null
  latitude: number | null
  longitude: number | null
  gps_radius_meters: number | null
  gps_verified_at: string | null
  crm_status: string
  hife_external_code: string | null
  penetration_go_no_go: PenetrationGoNoGo | null
  penetration_research_notes: string | null
  penetration_checklist: Json
  assigned_mr_employee_id: string | null
  assigned_sr_employee_id: string | null
  is_active: boolean
  created_at: string
  updated_at: string
  detailing_strategy: string
}

export interface HifeClinicAdminRow extends HifeClinicFieldRow {
  hustle_index: number | null
  academic_pride: number | null
  integrity_score: number | null
  source_clinic_customer_id?: string | null
}

export interface HifePharmacyFieldRow {
  id: string
  name: string
  customer_type: string
  territory_zone: string | null
  address_line: string | null
  city: string | null
  location: string | null
  contact_number: string | null
  latitude: number | null
  longitude: number | null
  gps_radius_meters: number | null
  crm_status: string
  hife_external_code: string | null
  penetration_go_no_go: PenetrationGoNoGo | null
  penetration_checklist: Json
  assigned_sr_employee_id: string | null
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface HifePharmacyAdminRow extends HifePharmacyFieldRow {
  source_clinic_customer_id: string | null
  penetration_research_notes: string | null
}

export interface HifeCustomerListItem {
  id: string
  name: string
  customer_type: HifeCustomerType
  territory_zone: string | null
  city: string | null
  crm_status: string
  penetration_go_no_go: PenetrationGoNoGo | null
}
