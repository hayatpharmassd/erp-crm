/** Multi-channel product seeding — partners & tracking (HIFE marketing plan). */

export type SeedingPartnerType =
  | 'influencer_social'
  | 'medical_professional'
  | 'pharmacy_partner'
  | 'community_leader'

export const PARTNER_TYPE_LABELS: Record<SeedingPartnerType, string> = {
  influencer_social: 'Influencer (social media)',
  medical_professional: 'Medical professional (doctor / clinic)',
  pharmacy_partner: 'Pharmacy partner (retailer)',
  community_leader: 'Community leader (NGO / local)',
}

/** Short label for table badges */
export const PARTNER_TYPE_SHORT: Record<SeedingPartnerType, string> = {
  influencer_social: 'Social',
  medical_professional: 'Clinical',
  pharmacy_partner: 'Retail',
  community_leader: 'Community',
}

export const PARTNER_TYPES_ORDER: SeedingPartnerType[] = [
  'influencer_social',
  'medical_professional',
  'pharmacy_partner',
  'community_leader',
]

/** Product categories available for seeding agreements (subset of full inventory). */
export type SeedingProductCategory = 'pharmaceuticals' | 'nutraceuticals' | 'cosmetics_skincare'

export const SEEDING_CATEGORY_LABELS: Record<SeedingProductCategory, string> = {
  pharmaceuticals: 'Pharmaceuticals',
  nutraceuticals: 'Nutraceuticals',
  cosmetics_skincare: 'Skincare / cosmetics',
}

export const SEEDING_CATEGORIES_ORDER: SeedingProductCategory[] = [
  'pharmaceuticals',
  'nutraceuticals',
  'cosmetics_skincare',
]

export type UgcStatus = 'sample_delivered' | 'post_live' | 'ugc_collected'

export const UGC_STATUS_LABELS: Record<UgcStatus, string> = {
  sample_delivered: 'Sample delivered',
  post_live: 'Post live',
  ugc_collected: 'UGC collected',
}

export function channelSummary(partnerType: SeedingPartnerType, category: SeedingProductCategory): string {
  return `${PARTNER_TYPE_SHORT[partnerType]} · ${SEEDING_CATEGORY_LABELS[category]}`
}

export function isValidPartnerType(v: string): v is SeedingPartnerType {
  return (PARTNER_TYPES_ORDER as string[]).includes(v)
}

export function isValidSeedingCategory(v: string): v is SeedingProductCategory {
  return (SEEDING_CATEGORIES_ORDER as string[]).includes(v)
}
