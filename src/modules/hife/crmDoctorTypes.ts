import type { Database } from '@/types/database'

export type CrmTerritorySegment = Database['public']['Enums']['crm_territory_segment']

export type CrmReferenceListKey =
  | 'medical_specialty'
  | 'major_tribe'
  | 'major_county'
  | 'workplace_type'

export interface CrmReferenceListItem {
  id: string
  list_key: CrmReferenceListKey
  label: string
  sort_order: number
  is_active: boolean
}

/** Doctor CRM row — mirrors public.crm_doctors (all profile fields optional). */
export interface CrmDoctor {
  id: string
  salutation: string | null
  first_name: string | null
  middle_name: string | null
  last_name: string | null
  preferred_name: string | null
  gender: string | null
  date_of_birth: string | null
  national_id: string | null
  phone_primary: string | null
  phone_secondary: string | null
  email: string | null
  whatsapp: string | null
  tribe: string | null
  county: string | null
  sub_county: string | null
  city_town: string | null
  physical_address: string | null
  photo_url: string | null
  medical_specialty: string | null
  sub_specialty: string | null
  qualification: string | null
  license_number: string | null
  medical_council_registration: string | null
  years_in_practice: number | null
  languages_spoken: string | null
  professional_notes: string | null
  workplace_name: string | null
  workplace_type: string | null
  workplace_address: string | null
  workplace_phone: string | null
  department: string | null
  facility_id: string | null
  clinic_customer_id: string | null
  facility_doctor_id: string | null
  monthly_patient_volume: number | null
  potential_score: number | null
  satisfaction_score: number | null
  last_contact_date: string | null
  next_follow_up_date: string | null
  visit_notes: string | null
  auto_classification: CrmTerritorySegment
  manual_classification_override: CrmTerritorySegment | null
  assigned_rep_profile_id: string | null
  created_by_profile_id: string | null
  created_at: string
  updated_at: string
}

export type CrmDoctorUpdate = Partial<
  Omit<CrmDoctor, 'id' | 'auto_classification' | 'created_at' | 'updated_at' | 'created_by_profile_id'>
>

export function crmDoctorDisplayName(d: Pick<CrmDoctor, 'preferred_name' | 'first_name' | 'middle_name' | 'last_name'>): string {
  const preferred = d.preferred_name?.trim()
  if (preferred) return preferred
  const parts = [d.first_name, d.middle_name, d.last_name].map((p) => p?.trim()).filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : 'Unnamed HCP'
}

export function effectiveDoctorClassification(
  d: Pick<CrmDoctor, 'auto_classification' | 'manual_classification_override'>,
): CrmTerritorySegment {
  return d.manual_classification_override ?? d.auto_classification
}
