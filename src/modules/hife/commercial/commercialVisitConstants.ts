/** Labels aligned with App_Visit_Specifications.txt */

export const EXPIRY_RISK_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: 'lt3mo', label: '<3 months' },
  { value: 'lt6mo', label: '<6 months' },
] as const

export type ExpiryRiskOption = (typeof EXPIRY_RISK_OPTIONS)[number]['value']

export const COMPETITOR_PRODUCT_PRESETS = [
  'Parallel import',
  'Generic substitute',
  'Regional challenger',
  'Hospital formulary alternate',
  'OTC overlap',
  'Other',
]

export const KEY_MESSAGE_OPTIONS = [
  'efficacy',
  'safety',
  'price_value',
  'new_campaign',
  'patient_profile',
] as const

export const OBJECTION_TYPES = [
  'price',
  'availability',
  'efficacy',
  'side_effects',
  'competitor_preference',
  'other',
] as const

export const COMMITMENT_TYPES = [
  'will_prescribe',
  'will_try_patients',
  'will_increase_usage',
  'will_switch_competitor',
  'will_attend_cme',
  'no_commitment',
] as const

export const FEEDBACK_TYPES = ['positive', 'neutral', 'negative', 'concern'] as const

export const CONCERN_AXES = ['price', 'availability', 'efficacy', 'side_effects'] as const

export const TERRITORY_LABEL: Record<'A' | 'B' | 'C', string> = {
  A: 'A — High value / volume',
  B: 'B — Medium potential',
  C: 'C — Strategic',
}
