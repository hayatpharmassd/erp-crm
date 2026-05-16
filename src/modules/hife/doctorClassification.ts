import type { CrmTerritorySegment } from './crmDoctorTypes'

export interface ClassificationThresholds {
  tier_a_min_patient_volume: number
  tier_a_min_potential_score: number
  tier_b_min_patient_volume: number
  tier_b_min_potential_score: number
}

export const DEFAULT_CLASSIFICATION_THRESHOLDS: ClassificationThresholds = {
  tier_a_min_patient_volume: 100,
  tier_a_min_potential_score: 7,
  tier_b_min_patient_volume: 50,
  tier_b_min_potential_score: 5,
}

/** Client-side mirror of crm_compute_doctor_auto_classification (for preview labels). */
export function computeDoctorAutoClassification(
  volume: number | null | undefined,
  score: number | null | undefined,
  thresholds: ClassificationThresholds = DEFAULT_CLASSIFICATION_THRESHOLDS,
): CrmTerritorySegment {
  if (volume == null && score == null) return 'C'
  const v = volume ?? 0
  const s = score ?? 0
  if (v > thresholds.tier_a_min_patient_volume && s > thresholds.tier_a_min_potential_score) return 'A'
  if (v > thresholds.tier_b_min_patient_volume || s > thresholds.tier_b_min_potential_score) return 'B'
  return 'C'
}

export function segmentBadgeVariant(seg: CrmTerritorySegment): 'green' | 'amber' | 'gray' {
  if (seg === 'A') return 'green'
  if (seg === 'B') return 'amber'
  return 'gray'
}
